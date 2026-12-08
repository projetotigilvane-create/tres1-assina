import multer from 'multer';
import Coherentpdf from 'coherentpdf';

// Só na memória: um arquivo de fora nunca entra na pasta de onde saem os anexos.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

export default async function decryptpdf(req, res) {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo.' });
  const password = req.body.password || '';
  try {
    const pdf = await Coherentpdf.fromMemory(req.file.buffer, password);
    await Coherentpdf.decryptPdf(pdf, password);
    const buffer = await Coherentpdf.toMemory(pdf, false, false);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="decrypted.pdf"',
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  } catch (err) {
    console.log('Error in decrypt file: ', err);
    let code = 400;
    let message = err?.[2]?.c ? err[2].c : 'Something went wrong.';
    if (err?.[2]?.c?.includes('Bad password') || err?.[2]?.c?.includes('decrypt_pdf_inner')) {
      code = 401;
      message = 'Incorrect password.';
    }
    return res.status(code).json({ error: message });
  }
}
