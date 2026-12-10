// Public settings a device needs before anyone signs in. Nothing secret here:
// a Google client id is meant to be in the page, and the rest are flags.

import { handler } from './_lib.js';
import { googleEnabled } from './_auth.js';

export default handler(async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).json({
    orgName: process.env.ORG_NAME || '',
    // Một lần triển khai phục vụ một đơn vị, nên mã nhóm do máy chủ quyết định.
    // Người đăng nhập không phải gõ, và cũng không gõ nhầm sang nhóm khác.
    workspace: (process.env.WORKSPACE || 'main').trim().toLowerCase(),
    google: {
      enabled: googleEnabled(),
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      openSignup: process.env.GOOGLE_OPEN_SIGNUP === '1',
      domains: (process.env.GOOGLE_ALLOWED_DOMAINS || '').split(',').map(s => s.trim()).filter(Boolean),
    },
    joinCodeRequired: Boolean(process.env.JOIN_CODES),
    keyAuth: process.env.ALLOW_KEY_AUTH === '1',
  });
});
