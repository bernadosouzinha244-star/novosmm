import crypto from 'node:crypto';

const STATUS_DETAIL_MESSAGES = {
  accredited: 'Pagamento aprovado com sucesso.',
  pending_contingency: 'Pagamento em análise operacional. Pode levar até 2 dias úteis.',
  pending_review_manual: 'Pagamento em revisão manual pelo Mercado Pago.',
  cc_rejected_bad_filled_card_number: 'Número do cartão inválido.',
  cc_rejected_bad_filled_date: 'Data de validade inválida.',
  cc_rejected_bad_filled_other: 'Verifique os dados do cartão informados.',
  cc_rejected_bad_filled_security_code: 'Código de segurança (CVV) inválido.',
  cc_rejected_blacklist: 'Não foi possível processar este cartão.',
  cc_rejected_call_for_authorize: 'É necessário autorizar o pagamento junto ao banco emissor.',
  cc_rejected_card_disabled: 'Cartão desativado. Ligue para o emissor para ativá-lo.',
  cc_rejected_card_error: 'Erro ao processar o cartão. Tente novamente.',
  cc_rejected_duplicated_payment: 'Já existe um pagamento recente com este valor.',
  cc_rejected_high_risk: 'Pagamento recusado pela análise antifraude do emissor/Mercado Pago.',
  cc_rejected_insufficient_amount: 'Saldo ou limite insuficiente no cartão.',
  cc_rejected_invalid_installments: 'O cartão não aceita a quantidade de parcelas selecionada.',
  cc_rejected_max_attempts: 'Limite de tentativas excedido. Tente outro cartão.',
  cc_rejected_other_reason: 'O banco emissor recusou o pagamento.',
};

const onlyDigits = (value) => String(value || '').replace(/\D/g, '');

const sanitizeDescriptor = (value) =>
  String(value || 'PAGAMENTO')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .slice(0, 13) || 'PAGAMENTO';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const accessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
  const publicKey = (process.env.MP_PUBLIC_KEY || '').trim();

  if (!accessToken) {
    return res.status(500).json({
      error: 'Variável de ambiente MP_ACCESS_TOKEN não configurada na Vercel.',
    });
  }

  // Evita o erro comum de misturar chave de Teste com chave de Producao
  if (publicKey) {
    const pubIsTest = publicKey.startsWith('TEST-');
    const tokIsTest = accessToken.startsWith('TEST-');
    if (pubIsTest !== tokIsTest) {
      return res.status(500).json({
        error:
          'Conflito de credenciais: MP_PUBLIC_KEY e MP_ACCESS_TOKEN precisam ser ambas de Teste (TEST-) ou ambas de Produção (APP_USR-).',
      });
    }
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;

    const {
      token,
      payment_method_id,
      issuer_id,
      installments,
      transaction_amount,
      product,
      payer,
    } = body || {};

    const amount = Number(transaction_amount);

    if (!Number.isFinite(amount) || amount < 5 || amount > 500000) {
      return res.status(400).json({
        error: 'O valor da transação deve estar entre R$ 5,00 e R$ 500.000,00.',
      });
    }

    if (!token || !payment_method_id || !installments) {
      return res.status(400).json({
        error: 'Dados de tokenização do cartão incompletos.',
      });
    }

    if (!payer?.email || !payer?.first_name || !payer?.identification?.number) {
      return res.status(400).json({
        error: 'Dados obrigatórios do comprador não informados.',
      });
    }

    const phoneDigits = onlyDigits(payer.phone);
    const areaCode = phoneDigits.slice(0, 2) || '11';
    const phoneNumber = phoneDigits.slice(2) || '999999999';
    const zipCode = onlyDigits(payer.address?.zip_code);
    const docNumber = onlyDigits(payer.identification.number);
    const docType = payer.identification.type || (docNumber.length > 11 ? 'CNPJ' : 'CPF');
    const streetNumberDigits = onlyDigits(payer.address?.street_number) || '0';
    const parsedIssuerId = Number(issuer_id);

    const itemId = String(product?.id || `PROD-${Date.now()}`).slice(0, 50);
    const itemTitle = String(product?.title || `Pedido Personalizado - R$ ${amount.toFixed(2)}`).slice(0, 120);
    const itemDescription = String(product?.description || 'Compra gerada via checkout personalizado').slice(0, 250);
    const externalReference = String(product?.orderCode || `ORD-${Date.now()}`).slice(0, 64);

    const paymentPayload = {
      transaction_amount: Number(amount.toFixed(2)),
      token,
      description: itemTitle,
      installments: Number(installments),
      payment_method_id,
      ...(Number.isFinite(parsedIssuerId) && parsedIssuerId > 0
        ? { issuer_id: parsedIssuerId }
        : {}),
      external_reference: externalReference,
      statement_descriptor: sanitizeDescriptor(process.env.MP_STATEMENT_DESCRIPTOR),
      payer: {
        email: payer.email.trim(),
        first_name: payer.first_name.trim(),
        last_name: (payer.last_name || '').trim(),
        identification: {
          type: docType,
          number: docNumber,
        },
        address: {
          zip_code: zipCode,
          street_name: (payer.address?.street_name || '').trim(),
          street_number: streetNumberDigits,
          neighborhood: (payer.address?.neighborhood || '').trim(),
          city: (payer.address?.city || '').trim(),
          federal_unit: (payer.address?.federal_unit || '').trim().toUpperCase().slice(0, 2),
        },
      },
      additional_info: {
        items: [
          {
            id: itemId,
            title: itemTitle,
            description: itemDescription,
            category_id: 'others',
            quantity: 1,
            unit_price: Number(amount.toFixed(2)),
          },
        ],
        payer: {
          first_name: payer.first_name.trim(),
          last_name: (payer.last_name || '').trim(),
          phone: {
            area_code: areaCode,
            number: phoneNumber,
          },
          address: {
            zip_code: zipCode,
            street_name: (payer.address?.street_name || '').trim(),
            street_number: Number(streetNumberDigits),
          },
        },
      },
    };

    const idempotencyKey = crypto.randomUUID();

    const mpResponse = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(paymentPayload),
    });

    const rawText = await mpResponse.text();
    let mpData;
    try {
      mpData = JSON.parse(rawText);
    } catch {
      mpData = { message: rawText || 'Resposta inválida do Mercado Pago.' };
    }

    if (!mpResponse.ok) {
      console.error('Erro Mercado Pago:', JSON.stringify(mpData));
      const causeText = Array.isArray(mpData.cause) && mpData.cause.length > 0
        ? mpData.cause.map((c) => `${c.code || ''}: ${c.description || ''}`).join(' | ')
        : '';

      return res.status(mpResponse.status).json({
        error: causeText
          ? `${mpData.message || 'Erro Mercado Pago'} (${causeText})`
          : mpData.message || 'Erro retornado pela API do Mercado Pago.',
        cause: mpData.cause || [],
      });
    }

    return res.status(200).json({
      id: mpData.id,
      status: mpData.status,
      status_detail: mpData.status_detail,
      friendly_message:
        STATUS_DETAIL_MESSAGES[mpData.status_detail] ||
        `Status: ${mpData.status} (${mpData.status_detail || 'sem detalhe'})`,
      transaction_amount: mpData.transaction_amount,
      installments: mpData.installments,
      payment_method_id: mpData.payment_method_id,
      card_last_four: mpData.card?.last_four_digits || null,
      external_reference: mpData.external_reference,
      date_created: mpData.date_created,
    });
  } catch (err) {
    console.error('Erro interno no servidor:', err);
    return res.status(500).json({
      error: 'Erro interno ao processar o pagamento.',
      details: err.message,
    });
  }
}
