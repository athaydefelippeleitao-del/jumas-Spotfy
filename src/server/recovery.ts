import nodemailer from 'nodemailer';

const site = 'https://jumas-spotfy.vercel.app';

export function recoveryMailer() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) return null;

  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return async (email: string, token: string, language: string) => {
    const es = language === 'es';
    const title = es ? 'Restablecer contraseña' : 'Redefinir senha';
    const intro = es
      ? 'Usa este enlace en los próximos 15 minutos para elegir tu nueva contraseña.'
      : 'Abra este link nos próximos 15 minutos para escolher sua nova senha.';
    const footer = es
      ? 'Si no solicitaste este cambio, ignora este correo.'
      : 'Se você não solicitou a troca, ignore este e-mail.';
    // O fragmento fica no navegador, fora dos logs de acesso e dos cabeçalhos HTTP.
    const link = site + '/#redefinir-senha=' + encodeURIComponent(token);
    await transport.sendMail({
      from: { name: 'JUMAS Cancioneiro', address: user },
      to: { name: '', address: email },
      subject: title + ' · JUMAS Cancioneiro',
      text: [intro, link, footer].join('\n\n'),
      html: `<div style="font:16px/1.5 Arial,sans-serif;color:#222">
        <strong>JUMAS Cancioneiro</strong><p>${intro}</p>
        <a style="display:inline-block;color:white;background:#118544;border-radius:10px;padding:12px 20px" href="${link}">${title}</a>
        <p>${footer}</p></div>`,
    });
  };
}

// O atalho do Windows pede o envio ao mesmo servidor que valida o link.
export async function requestCloudRecovery(email: string, language: string) {
  const response = await fetch(site + '/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, language }),
    signal: AbortSignal.timeout(14000),
    redirect: 'error',
  });
  return response.status;
}
