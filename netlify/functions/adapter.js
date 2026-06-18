export default async function adapter(request, context, vercelHandler) {
  // 1. Parse query parameters
  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams.entries());

  // 2. Parse body
  let body = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        body = await request.json();
      } catch (e) {
        try {
          body = await request.text();
        } catch (err) {}
      }
    } else {
      try {
        body = await request.text();
      } catch (err) {}
    }
  }

  // 3. Construct Vercel-like req object
  const req = {
    method: request.method,
    headers: Object.fromEntries(request.headers.entries()),
    query,
    body,
    url: request.url,
    env: process.env
  };

  // 4. Construct Vercel-like res object
  let statusCode = 200;
  const responseHeaders = new Headers();
  let responseBody = '';
  
  // CORS e headers de segurança são definidos pelo handler — não sobrescrever aqui
  // O handler (api/db.js) define Access-Control-Allow-Origin restrito
  responseHeaders.set('X-Content-Type-Options', 'nosniff');
  responseHeaders.set('X-Frame-Options', 'DENY');
  responseHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  let resolvePromise;
  const responsePromise = new Promise(resolve => {
    resolvePromise = resolve;
  });

  let finished = false;
  const finish = () => {
    if (!finished) {
      finished = true;
      resolvePromise();
    }
  };

  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    setHeader(name, value) {
      responseHeaders.set(name, value);
      return res;
    },
    json(data) {
      responseHeaders.set('Content-Type', 'application/json');
      responseBody = JSON.stringify(data);
      finish();
      return res;
    },
    send(data) {
      if (typeof data === 'object') {
        responseHeaders.set('Content-Type', 'application/json');
        responseBody = JSON.stringify(data);
      } else {
        responseBody = String(data);
      }
      finish();
      return res;
    },
    end() {
      finish();
      return res;
    }
  };

  // 5. Run the Vercel handler
  try {
    await vercelHandler(req, res);
  } catch (err) {
    console.error("Adapter error running handler:", err);
    statusCode = 500;
    responseBody = JSON.stringify({ error: err.message || String(err) });
    finish();
  }

  // Wait for handler to respond
  await responsePromise;

  return new Response(responseBody, {
    status: statusCode,
    headers: responseHeaders
  });
}
