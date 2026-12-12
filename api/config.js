export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const publicKey = (process.env.MP_PUBLIC_KEY || '').trim();

  if (!publicKey) {
    return res.status(500).json({
      error: 'Variável de ambiente MP_PUBLIC_KEY não configurada na Vercel.',
    });
  }

  const environment = publicKey.startsWith('TEST-') ? 'sandbox' : 'production';

  return res.status(200).json({
    publicKey,
    environment,
  });
}
