export async function triggerN8nWorkflow(params: {
  workflowSlugOrUrl: string;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number; response: unknown }> {
  const baseUrl = process.env.N8N_WEBHOOK_BASE_URL?.trim();
  const secret = process.env.N8N_API_SECRET?.trim();

  const targetUrl = /^https?:\/\//i.test(params.workflowSlugOrUrl)
    ? params.workflowSlugOrUrl
    : baseUrl
    ? `${baseUrl.replace(/\/+$/, "")}/${params.workflowSlugOrUrl.replace(/^\/+/, "")}`
    : "";

  if (!targetUrl) {
    throw new Error(
      "N8N_WEBHOOK_BASE_URL is not configured in .env.local (or provide a full webhook URL)."
    );
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (secret) {
    headers["x-rias-secret"] = secret;
  }

  const res = await fetch(targetUrl, {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers,
    body: JSON.stringify({
      source: "rias-os",
      timestamp: new Date().toISOString(),
      ...params.payload,
    }),
  });

  const text = await res.text().catch(() => "");
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain text response
  }

  if (!res.ok) {
    throw new Error(`n8n webhook returned HTTP ${res.status}: ${text.slice(0, 180)}`);
  }

  return {
    ok: true,
    status: res.status,
    response: parsed,
  };
}
