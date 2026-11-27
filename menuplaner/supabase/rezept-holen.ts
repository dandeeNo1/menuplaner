// Supabase Edge Function «rezept-holen»
// Holt eine Rezeptseite ab und gibt sie an den Menüplaner weiter.
// Erlaubt sind nur die Rezept-Webseiten in der Liste unten (Schutz vor Missbrauch).
// Neue Webseite gewünscht? Einfach den Namen in die Liste ergänzen und neu veröffentlichen.

const ERLAUBTE_SEITEN = [
  'swissmilk.ch',
  'bettybossi.ch',
  'fooby.ch',
  'migusto.migros.ch',
  'wildeisen.ch',
  'gutekueche.ch',
  'chefkoch.de',
  'lecker.de',
  'essen-und-trinken.de',
  'eatsmarter.de',
  'kitchenstories.com',
  'hellofresh.ch',
  'hellofresh.de',
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function fehler(text: string, status: number) {
  return new Response(JSON.stringify({ error: text }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function erlaubt(u: URL) {
  return u.protocol === 'https:' &&
    ERLAUBTE_SEITEN.some((d) => u.hostname === d || u.hostname.endsWith('.' + d));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return fehler('Nicht erlaubt', 405);

  let ziel: URL;
  try {
    ziel = new URL(new URL(req.url).searchParams.get('url') ?? '');
  } catch {
    return fehler('Das ist kein gültiger Link.', 400);
  }
  if (!erlaubt(ziel)) {
    return fehler(`Die Webseite ${ziel.hostname} ist noch nicht freigeschaltet.`, 403);
  }

  try {
    const res = await fetch(ziel, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36',
        'Accept': 'text/html',
        'Accept-Language': 'de-CH,de;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    if (!erlaubt(new URL(res.url))) return fehler('Die Seite leitet auf eine andere Webseite um.', 403);
    if (!res.ok) return fehler(`Die Seite antwortet nicht (Fehler ${res.status}).`, 502);
    const html = (await res.text()).slice(0, 3_000_000);
    return new Response(html, {
      headers: { ...CORS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch {
    return fehler('Die Seite konnte nicht geholt werden.', 502);
  }
});
