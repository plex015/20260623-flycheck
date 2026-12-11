const SERPAPI_ENDPOINT = 'https://serpapi.com/search.json';
const DEALS_DURATION_BY_UI_VALUE = {
  1: '2',
  2: '1',
  3: '3',
};
const ROUTE_FALLBACK_AIRPORTS = [
  { code: 'BGY', city: 'Bergamo / Milano', country: 'Italia' },
  { code: 'FCO', city: 'Roma', country: 'Italia' },
  { code: 'ATH', city: 'Atena', country: 'Grecia' },
  { code: 'VIE', city: 'Viena', country: 'Austria' },
];
const NIGHTS_BY_UI_VALUE = {
  1: 3,
  2: 7,
  3: 14,
};

function withoutKey(params) {
  if (!params) return params;
  const { api_key: _ignored, ...rest } = params;
  return rest;
}

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

async function fetchSerpApi(params) {
  const serpResponse = await fetch(`${SERPAPI_ENDPOINT}?${params.toString()}`);
  const data = await serpResponse.json();
  return { serpResponse, data };
}

function getUrlParam(url, key) {
  if (!url) return '';

  try {
    return new URL(url).searchParams.get(key) || '';
  } catch {
    return '';
  }
}

function getDealDate(deal, directKey, serpApiKey) {
  return (
    deal[directKey] ||
    getUrlParam(deal.serpapi_flight_link, serpApiKey) ||
    getUrlParam(deal.flight_link, serpApiKey)
  );
}

function normalizeDeals(deals) {
  return (deals || []).map((deal) => ({
    destination_id: deal.destination_id,
    name: deal.name,
    country: deal.country,
    destination_airport: { code: deal.arrival_airport_code || '' },
    start_date: getDealDate(deal, 'start_date', 'outbound_date'),
    end_date: getDealDate(deal, 'end_date', 'return_date'),
    flight_price: deal.price,
    average_price: Number(deal.average_price) || null,
    discount_percentage: Number(deal.discount_percentage) || null,
    flight_duration: deal.flight_duration,
    number_of_stops: deal.stops,
    airline: deal.airline,
    airline_code: deal.airline_code,
    link: deal.flight_link || deal.serpapi_flight_link,
    serpapi_link: deal.serpapi_flight_link,
    thumbnail: deal.thumbnail,
    description: deal.description,
    highlights: deal.highlights,
  }));
}

function isoDateAfter(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function nextTwelveMonthsWindow() {
  return `${isoDateAfter(1)},${isoDateAfter(365)}`;
}

function normalizeFlightOption(option, destination, outboundDate, returnDate) {
  const legs = option.flights || [];
  const firstLeg = legs[0] || {};
  const lastLeg = legs[legs.length - 1] || {};
  const arrivalAirport = lastLeg.arrival_airport || {};
  const airportCode = arrivalAirport.id || destination.code;

  return {
    destination_id: airportCode,
    name: destination.city || arrivalAirport.name || airportCode,
    country: destination.country || '',
    destination_airport: { code: airportCode },
    start_date: outboundDate,
    end_date: returnDate,
    flight_price: option.price,
    average_price: null,
    discount_percentage: null,
    flight_duration: option.total_duration,
    number_of_stops: Math.max(0, legs.length - 1),
    airline: firstLeg.airline || 'Google Flights',
    airline_code: '',
    link: 'https://www.google.com/travel/flights',
  };
}

async function fetchRouteFallback({ departure, adults, currency, maxPrice, travelDuration }) {
  const outboundDate = isoDateAfter(45);
  const returnDate = isoDateAfter(45 + (NIGHTS_BY_UI_VALUE[travelDuration] || 7));

  const searches = ROUTE_FALLBACK_AIRPORTS.map(async (destination) => {
    const params = new URLSearchParams({
      engine: 'google_flights',
      api_key: process.env.SERPAPI_KEY,
      departure_id: departure,
      arrival_id: destination.code,
      outbound_date: outboundDate,
      return_date: returnDate,
      adults: String(adults),
      currency,
      type: '1',
      sort_by: '2',
      max_price: String(maxPrice),
      hl: 'en',
      gl: 'us',
    });

    const { serpResponse, data } = await fetchSerpApi(params);
    if (!serpResponse.ok || data.error) return null;

    const options = [...(data.best_flights || []), ...(data.other_flights || [])]
      .filter((option) => Number(option.price) > 0)
      .sort((a, b) => Number(a.price) - Number(b.price));

    return options[0] ? normalizeFlightOption(options[0], destination, outboundDate, returnDate) : null;
  });

  const settled = await Promise.allSettled(searches);
  return settled
    .filter((result) => result.status === 'fulfilled' && result.value)
    .map((result) => result.value)
    .sort((a, b) => Number(a.flight_price) - Number(b.flight_price));
}

const EXPLORE_DURATION_BY_UI_VALUE = { 1: '1', 2: '2', 3: '3' };

function normalizeExploreDestinations(destinations) {
  return (destinations || [])
    .filter((item) => Number(item.flight_price) > 0)
    .map((item) => ({
      destination_id: item.destination_id,
      name: item.name,
      country: item.country,
      destination_airport: { code: item.destination_airport?.code || '' },
      start_date: item.start_date,
      end_date: item.end_date,
      flight_price: item.flight_price,
      average_price: null,
      discount_percentage: null,
      flight_duration: item.flight_duration,
      number_of_stops: item.number_of_stops,
      airline: item.airline,
      airline_code: item.airline_code,
      link: item.link || 'https://www.google.com/travel/explore',
      thumbnail: item.thumbnail,
    }));
}

async function fetchTravelExplore({ departure, adults, currency, maxPrice, travelDuration }) {
  const params = new URLSearchParams({
    engine: 'google_travel_explore',
    api_key: process.env.SERPAPI_KEY,
    departure_id: departure,
    type: '1',
    month: '0',
    travel_duration: EXPLORE_DURATION_BY_UI_VALUE[travelDuration] || '2',
    travel_mode: '1',
    adults: String(adults),
    currency,
    max_price: String(maxPrice),
    hl: 'ro',
    gl: 'ro',
  });
  const { serpResponse, data } = await fetchSerpApi(params);
  if (!serpResponse.ok || data.error) return { error: data.error || `SerpApi HTTP ${serpResponse.status}`, destinations: [] };
  return { destinations: normalizeExploreDestinations(data.destinations) };
}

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
    const adults = Math.max(1, Math.min(9, Number(body.adults ?? body.people ?? 1)));
    const currency = String(body.currency || 'EUR').trim().toUpperCase();
    const maxPrice = Math.max(1, Number(body.maxPrice || 250));
    const travelDuration = String(body.travelDuration || '1');
    const debug = Boolean(body.debug);
    const allowFallback = Boolean(body.allowFallback);

    if (!departure) {
      sendJson(response, 400, { error: 'Alege aeroportul sau orasul de plecare.' });
      return;
    }

    const baseParams = {
      engine: 'google_flights_deals',
      api_key: process.env.SERPAPI_KEY,
      departure_id: departure,
      currency,
      hl: 'ro',
      gl: 'ro',
      outbound_date: nextTwelveMonthsWindow(),
    };

    const attempts = [
      {
        ...baseParams,
        type: '1',
        adults: String(adults),
        travel_duration: DEALS_DURATION_BY_UI_VALUE[travelDuration] || travelDuration,
        max_price: String(maxPrice),
      },
    ];

    let lastData = null;
    let lastStatus = 502;
    let usedAttempt = null;
    const errors = [];

    for (const attempt of attempts) {
      const params = new URLSearchParams(attempt);
      const { serpResponse, data } = await fetchSerpApi(params);
      lastData = data;
      lastStatus = serpResponse.status;

      if (!serpResponse.ok || data.error) {
        errors.push(data.error || `SerpApi HTTP ${serpResponse.status}`);
        usedAttempt = attempt;
        continue;
      }

      if (Array.isArray(data.deals) && data.deals.length) {
        const destinations = normalizeDeals(data.deals);
        sendJson(response, 200, {
          destinations,
          source: 'google_flights_deals',
          fallback: 'filtered',
          ...(debug
            ? {
                debug: {
                  keys: Object.keys(data),
                  status: data.search_metadata?.status,
                  parameters: data.search_parameters,
                  dealsCount: data.deals.length,
                },
              }
            : {}),
        });
        return;
      }

      usedAttempt = attempt;
    }

    const explore = await fetchTravelExplore({ departure, adults, currency, maxPrice, travelDuration });
    if (explore.destinations.length) {
      sendJson(response, 200, {
        destinations: explore.destinations,
        source: 'google_travel_explore',
        fallback: 'explore',
        ...(debug ? { attempts: errors } : {}),
      });
      return;
    }
    if (explore.error) errors.push(explore.error);

    if (lastData?.error || !lastData) {
      const routeFallback = !allowFallback ? [] : await fetchRouteFallback({
        departure,
        adults,
        currency,
        maxPrice,
        travelDuration,
      });

      if (routeFallback.length) {
        sendJson(response, 200, {
          destinations: routeFallback,
          source: 'google_flights_route_fallback',
          fallback: 'routes',
          ...(debug ? { attempts: errors } : {}),
        });
        return;
      }

      sendJson(response, lastStatus === 200 ? 424 : lastStatus, {
        error: errors.find(Boolean) || lastData?.error || 'SerpApi nu a returnat rezultate.',
        ...(debug ? { attempts: errors } : {}),
      });
      return;
    }

    const routeFallback = !allowFallback ? [] : await fetchRouteFallback({
      departure,
      adults,
      currency,
      maxPrice,
      travelDuration,
    });

    if (routeFallback.length) {
      sendJson(response, 200, {
        destinations: routeFallback,
        source: 'google_flights_route_fallback',
        fallback: 'routes',
        ...(debug
          ? {
              debug: {
                keys: Object.keys(lastData),
                status: lastData.search_metadata?.status,
                parameters: lastData.search_parameters || withoutKey(usedAttempt),
                dealsCount: Array.isArray(lastData.deals) ? lastData.deals.length : null,
              },
            }
          : {}),
      });
      return;
    }

    sendJson(response, 200, {
      destinations: [],
      source: 'google_flights_deals',
      ...(debug
        ? {
            debug: {
              keys: Object.keys(lastData),
              status: lastData.search_metadata?.status,
              parameters: lastData.search_parameters || withoutKey(usedAttempt),
              dealsCount: Array.isArray(lastData.deals) ? lastData.deals.length : null,
            },
          }
        : {}),
    });
  } catch (error) {
    sendJson(response, 500, { error: error.message || 'Eroare necunoscuta.' });
  }
}
