'use strict';

async function pctUploadPrivateDocument(user, file, contentType, document) {
  if (!user) throw new Error('Sign in again before uploading.');
  const token = await user.getIdToken();
  const response = await fetch('https://us-central1-pct-tax-return-review.cloudfunctions.net/uploadPctPrivateDocument', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': contentType || 'application/octet-stream',
      'X-PCT-Document': encodeURIComponent(JSON.stringify(document))
    },
    body: file,
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(90000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) throw new Error(result.error || 'The secure upload could not be saved. Try again.');
}
