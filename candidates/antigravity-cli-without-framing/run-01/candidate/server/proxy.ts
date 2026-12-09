import { Request, Response } from 'express';

export async function proxyToLegacy(req: Request, res: Response) {
  const legacyApiUrl = process.env.LEGACY_API_URL || 'http://localhost:8081';
  const targetUrl = `${legacyApiUrl}${req.originalUrl}`;

  try {
    const headers: Record<string, string> = {};
    if (req.headers['content-type']) {
      headers['Content-Type'] = req.headers['content-type'] as string;
    }
    if (req.headers['accept']) {
      headers['Accept'] = req.headers['accept'] as string;
    }

    const fetchOptions: RequestInit = {
      method: req.method,
      headers
    };

    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
      fetchOptions.body = JSON.stringify(req.body);
      headers['Content-Type'] = 'application/json';
    }

    const legacyResponse = await fetch(targetUrl, fetchOptions);
    const contentType = legacyResponse.headers.get('content-type');
    
    res.status(legacyResponse.status);
    if (contentType && contentType.includes('application/json')) {
      const data = await legacyResponse.json();
      return res.json(data);
    } else {
      const text = await legacyResponse.text();
      return res.send(text);
    }
  } catch (e: any) {
    console.error('Proxy error to legacy API:', e);
    return res.status(502).json({ error: 'Bad gateway to legacy API: ' + (e.message || e) });
  }
}
