import axios from 'axios';
import { cloudServerUrl, serverAppId } from '../../Utils.js';
import { ipDe, limitar, redeDoIp } from '../tres1/base.js';
import { antesDeEntrar } from '../tres1/contas.js';
import { pessoaNoDocumento, registrar, trilhaDe } from '../tres1/trilha.js';
import { checkEmailOtp, getOtpEmail } from './emailOtp.js';

export default async function AuthLoginAsMail(request) {
  const email = getOtpEmail(request.params.email);
  await limitar(`codigo-tentar-ip:${redeDoIp(ipDe(request))}`, 40, 3600);
  const verification = await checkEmailOtp(email, request.params.otp);
  if (verification === 'missing') return 'user not found!';
  if (verification === 'invalid') return 'Invalid Otp';

  try {
    const query = new Parse.Query(Parse.User);
    query.equalTo('email', email);
    const user = await query.first({ useMasterKey: true });
    if (!user) return 'user not found!';
    await antesDeEntrar({ object: user });

    const { data: result } = await axios({
      method: 'POST',
      url: `${cloudServerUrl}/loginAs`,
      headers: {
        'Content-Type': 'application/json;charset=utf-8',
        'X-Parse-Application-Id': serverAppId,
        'X-Parse-Master-Key': process.env.MASTER_KEY,
      },
      params: { userId: user.id },
    });
    if (!result?.sessionToken) {
      throw new Parse.Error(500, 'Could not create a guest sign-in session.');
    }

    if (!result.emailVerified) {
      user.set('emailVerified', true);
      await user.save(null, { useMasterKey: true });
    }
    const { docId } = request.params;
    if (docId) {
      const p = await pessoaNoDocumento({ user, headers: request.headers }, docId);
      const envio = (await trilhaDe(docId)).findLast(l => l.evento === 'codigo' && l.userId === user.id);
      await registrar(docId, 'codigoCerto', {
        request,
        userId: user.id,
        nome: p.nome,
        email: p.email,
        detalhe: envio?.detalhe || 'Por e-mail',
      });
    }
    return result;
  } catch (err) {
    console.error('AuthLoginAsMail failed:', err.message);
    if (err instanceof Parse.Error) throw err;
    const { code, error } = err.response?.data ?? {};
    if (Number.isInteger(code) && typeof error === 'string') {
      throw new Parse.Error(code, error);
    }
    throw new Parse.Error(500, 'Could not create a guest sign-in session.');
  }
}
