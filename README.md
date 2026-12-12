# Checkout Transparente Mercado Pago (Vercel)

Projeto pronto para deploy na **Vercel** com:
- **Landing Page** para escolha de valor entre **R$ 5,00 e R$ 500.000,00**
- **Carrinho dinâmico** que gera um novo produto (SKU + código de pedido) a cada geração
- **Checkout Transparente** usando o **MercadoPago.js SDK v2** + API oficial `POST /v1/payments`
- Sem camada de 3DS ou travas extras no frontend (ideal para testes iniciais)

## Variáveis de Ambiente na Vercel

Configure em **Settings -> Environment Variables**:
- `MP_PUBLIC_KEY`: Public Key do Mercado Pago
- `MP_ACCESS_TOKEN`: Access Token do Mercado Pago
- `MP_STATEMENT_DESCRIPTOR` *(opcional)*: Nome exibido na fatura do cartão (até 13 letras)
