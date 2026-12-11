const SERPAPI_ENDPOINT = 'https://serpapi.com/search.json';
const IATA = /^[A-Z]{3}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

// Verifica o ruta + date in Google Flights si intoarce "price_insights":
// nivelul pretului (low / typical / high) si intervalul obisnuit de pret.
// Costa 1 credit SerpApi.
export default async function handler(request, response) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Metoda nepermisa.' });
    return;
  }

  if (!process.env.SERPAPI_KEY) {
    sendJson(response, 500, { error: 'Lipseste variabila de mediu SERPAPI_KEY pe server.' });
    return;
  }

  try {
    const body = request.body || {};
    const departure = String(body.departure || '').trim().toUpperCase();
    const arrival = String(body.arrival || '').trim().toUpperCase();
    const outboundDate = String(body.outboundDate || '').trim();
    const returnDate = String(body.returnDate || '').trim();
    const adults = Math.max(1, Math.min(9, Number(body.adults || 1)));
    const currency = String(body.currency || 'EUR').trim().toUpperCase();

    if (!IATA.test(departure) || !IATA.test(arrival)) {
      sendJson(response, 400, { error: 'Foloseste coduri de aeroport din 3 litere (ex. OTP, BGY).' });
      return;
    }
    if (!ISO_DATE.test(outboundDate) || !ISO_DATE.test(returnDate)) {
      sendJson(response, 400, { error: 'Alege data de plecare si data de intoarcere.' });
      return;
    }

    const params = new URLSearchParams({
      engine: 'google_flights',
      api_key: process.env.SERPAPI_KEY,
      departure_id: departure,
      arrival_id: arrival,
      outbound_date: outboundDate,
      return_date: returnDate,
      type: '1',
      adults: String(adults),
      currency,
      hl: 'ro',
      gl: 'ro',
    });

    const serpResponse = await fetch(`${SERPAPI_ENDPOINT}?${params.toString()}`);
    const data = await serpResponse.json();

    if (!serpResponse.ok || data.error) {
      sendJson(response, serpResponse.ok ? 424 : serpResponse.status, {
        error: data.error || `SerpApi HTTP ${serpResponse.status}`,
      });
      return;
    }

    const insights = data.price_insights || {};
    const options = [...(data.best_flights || []), ...(data.other_flights || [])]
      .map((option) => Number(option.price))
      .filter((price) => price > 0);
    const lowestPrice = Number(insights.lowest_price) || (options.length ? Math.min(...options) : null);
    const range = Array.isArray(insights.typical_price_range)
      ? insights.typical_price_range.map(Number).filter((value) => value > 0)
      : [];
    const history = Array.isArray(insights.price_history)
      ? insights.price_history
          .map((point) => Number(Array.isArray(point) ? point[1] : NaN))
          .filter((value) => value > 0)
      : [];

    sendJson(response, 200, {
      departure,
      arrival,
      outboundDate,
      returnDate,
      currency,
      lowestPrice,
      priceLevel: insights.price_level || null,
      typicalRange: range.length === 2 ? range : null,
      historyMin: history.length ? Math.min(...history) : null,
      historyMax: history.length ? Math.max(...history) : null,
      flightsUrl: data.search_metadata?.google_flights_url || 'https://www.google.com/travel/flights',
    });
  } catch (error) {
    sendJson(response, 500, { error: error.message || 'Eroare necunoscuta.' });
  }
}
