import { handler, getDb } from './_lib.js';

export default handler(async (req, res) => {
  let dbState = 'off';
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    dbState = 'ok';
  } catch (err) {
    dbState = 'error: ' + err.message;
  }
  res.status(200).json({ ok: true, db: dbState, at: new Date().toISOString() });
});
