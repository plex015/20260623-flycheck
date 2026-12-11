import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  Globe2,
  Plane,
  RefreshCcw,
  Search,
  Users,
  X,
} from 'lucide-react';
import './styles.css';

const EXPLORE_ENDPOINT = '/api/explore';
const USAGE_ENDPOINT = '/api/usage';
const INSIGHTS_ENDPOINT = '/api/insights';
const CACHE_PREFIX = 'flycheck-cache:';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

function readCache(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || Date.now() - entry.savedAt > CACHE_TTL_MS) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return entry.data;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // cache-ul este optional
  }
}

const dateFormatter = new Intl.DateTimeFormat('ro-RO', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
});

const toDate = (iso) => {
  if (!iso) return null;
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDateRange = (startIso, endIso) => {
  const start = toDate(startIso);
  const end = toDate(endIso);

  if (start && end) return `${dateFormatter.format(start)} - ${dateFormatter.format(end)}`;
  if (start) return dateFormatter.format(start);
  if (end) return dateFormatter.format(end);
  return 'Data indisponibila';
};

const formatMoney = (amount, currency) =>
  new Intl.NumberFormat('ro-RO', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);

const durationOptions = [
  { value: '1', label: 'Weekend', note: '2-4 nopti' },
  { value: '2', label: 'O saptamana', note: '5-8 nopti' },
  { value: '3', label: 'Doua saptamani', note: '10-16 nopti' },
];

function getNights(flight) {
  const start = toDate(flight.outboundDate);
  const end = toDate(flight.returnDate);
  if (!start || !end) return null;

  const nights = Math.round((end - start) / (24 * 60 * 60 * 1000));
  return Number.isFinite(nights) && nights > 0 ? nights : null;
}

function toFlightsLink(link) {
  if (!link) return 'https://www.google.com/travel/flights';
  return link.replace('/travel/explore', '/travel/flights');
}

function extractDestination(destination, settings, durationValue) {
  return {
    id: `${durationValue}-${destination.destination_id || destination.name}-${destination.start_date}-${destination.flight_price}`,
    price: Number(destination.flight_price),
    averagePrice: Number(destination.average_price) || null,
    discountPercentage: Number(destination.discount_percentage) || null,
    currency: settings.currency,
    destination: destination.name || 'Destinatie',
    country: destination.country || 'Oriunde',
    airport: destination.destination_airport?.code || '',
    outboundDate: destination.start_date,
    returnDate: destination.end_date,
    airline: destination.airline || 'Google Flights',
    bookingUrl: toFlightsLink(destination.link),
    exploreUrl: destination.link || 'https://www.google.com/travel/explore',
    durationBucket: durationValue,
  };
}

async function fetchExploreDestinations(settings, travelDuration, signal) {
  const payload = {
    departure: settings.departure.trim().toUpperCase(),
    adults: Number(settings.adults),
    currency: settings.currency,
    maxPrice: Number(settings.maxPrice),
    travelDuration,
    allowFallback: Boolean(settings.allowFallback),
  };
  const cacheKey = JSON.stringify(payload);
  let data = readCache(cacheKey);

  if (!data) {
    const response = await fetch(EXPLORE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    data = await response.json();
    if (!response.ok) throw new Error(data.error || `API ${response.status}`);
    if (data.error) throw new Error(data.error);
    writeCache(cacheKey, data);
  }

  return (data.destinations || [])
    .map((destination) => extractDestination(destination, settings, travelDuration))
    .filter((flight) => flight.price > 0 && flight.price <= Number(settings.maxPrice));
}

async function scanExplore(settings, onProgress, signal) {
  const selectedDurations = settings.travelDurations;
  const results = [];
  let completed = 0;

  for (const durationValue of selectedDurations) {
    if (signal.aborted) break;

    const destinations = await fetchExploreDestinations(settings, durationValue, signal);
    results.push(...destinations);
    completed += 1;
    onProgress({ completed, total: selectedDurations.length });
  }

  const unique = new Map();
  for (const result of results) {
    const key = `${result.destination}-${result.outboundDate}-${result.returnDate}-${result.price}`;
    if (!unique.has(key)) unique.set(key, result);
  }

  return [...unique.values()].sort(
    (a, b) => a.price - b.price || a.destination.localeCompare(b.destination),
  );
}

async function fetchUsage(signal) {
  const response = await fetch(USAGE_ENDPOINT, { signal });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Cota SerpApi este disponibilă după publicarea pe Vercel.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `API ${response.status}`);
  return data;
}

async function fetchInsights(payload) {
  const cacheKey = `insights:${JSON.stringify(payload)}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;

  const response = await fetch(INSIGHTS_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || `API ${response.status}`);
  writeCache(cacheKey, data);
  return data;
}

const PRICE_LEVELS = {
  low: { label: 'Super ofertă: preț sub normal', tone: 'low' },
  typical: { label: 'Preț normal', tone: 'typical' },
  high: { label: 'Preț peste normal', tone: 'high' },
};

function InsightBox({ insight }) {
  if (!insight) return null;
  if (insight.loading) return <div className="insight-box">Verific prețul față de normal...</div>;
  if (insight.error) return <div className="insight-box high">{insight.error}</div>;

  const data = insight.data;
  const level = PRICE_LEVELS[data.priceLevel] || { label: 'Google nu are încă un istoric pentru ruta asta', tone: 'typical' };
  const [low, high] = data.typicalRange || [];
  const mid = low && high ? (low + high) / 2 : null;
  const diff = mid && data.lowestPrice ? Math.round(((data.lowestPrice - mid) / mid) * 100) : null;

  return (
    <div className={`insight-box ${level.tone}`}>
      <strong>{level.label}</strong>
      {data.lowestPrice && <span>Acum: {formatMoney(data.lowestPrice, data.currency)}</span>}
      {low && high && <span>De obicei: {formatMoney(low, data.currency)} - {formatMoney(high, data.currency)}</span>}
      {diff !== null && diff !== 0 && (
        <span>{diff < 0 ? `cu ${Math.abs(diff)}% sub` : `cu ${diff}% peste`} mijlocul intervalului obișnuit</span>
      )}
      {data.historyMin && <span>Minimul recent: {formatMoney(data.historyMin, data.currency)}</span>}
      <a href={data.flightsUrl} target="_blank" rel="noreferrer">Deschide în Google Flights</a>
    </div>
  );
}

function App() {
  const [settings, setSettings] = useState({
    departure: 'OTP',
    adults: 2,
    maxPrice: 250,
    currency: 'EUR',
    travelDurations: ['2'],
    allowFallback: false,
  });
  const [flights, setFlights] = useState([]);
  const [progress, setProgress] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  const [notice, setNotice] = useState('Alege criteriile si porneste cautarea live.');
  const [controller, setController] = useState(null);
  const [usage, setUsage] = useState(null);
  const [usageNotice, setUsageNotice] = useState('Apasa refresh pentru quota SerpApi.');
  const [isUsageLoading, setIsUsageLoading] = useState(false);
  const [insights, setInsights] = useState({});
  const [route, setRoute] = useState({ arrival: '', outboundDate: '', returnDate: '' });

  const visibleFlights = useMemo(
    () => flights.filter((flight) => flight.price <= Number(settings.maxPrice)),
    [flights, settings.maxPrice],
  );

  const belowAverageCount = useMemo(
    () => visibleFlights.filter((flight) => flight.averagePrice && flight.price < flight.averagePrice).length,
    [visibleFlights],
  );

  const update = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const searchCost = settings.travelDurations.length * (settings.allowFallback ? 7 : 3);

  const refreshUsage = async () => {
    setIsUsageLoading(true);
    try {
      const nextUsage = await fetchUsage();
      setUsage(nextUsage);
      setUsageNotice('Actualizat acum.');
    } catch (error) {
      setUsageNotice(error.message);
    } finally {
      setIsUsageLoading(false);
    }
  };

  useEffect(() => {
    refreshUsage();
  }, []);

  const toggleDuration = (value) => {
    setSettings((current) => {
      const exists = current.travelDurations.includes(value);
      const nextDurations = exists
        ? current.travelDurations.filter((item) => item !== value)
        : [...current.travelDurations, value];

      return {
        ...current,
        travelDurations: nextDurations.length ? nextDurations : [value],
      };
    });
  };

  const runSearch = async (event) => {
    event.preventDefault();
    setProgress(null);

    const activeController = new AbortController();
    setController(activeController);
    setIsSearching(true);
    setNotice('Caut zboruri live in Google Flights pentru date flexibile.');
    setProgress({ completed: 0, total: settings.travelDurations.length });

    try {
      const liveFlights = await scanExplore(settings, setProgress, activeController.signal);
      setFlights(liveFlights);
      setNotice(liveFlights.length ? `Am gasit ${liveFlights.length} destinatii sub pretul ales.` : 'Nu am gasit destinatii sub pretul ales.');
      refreshUsage();
    } catch (error) {
      if (error.name !== 'AbortError') setNotice(error.message);
    } finally {
      setIsSearching(false);
      setController(null);
    }
  };

  const checkInsight = async (key, payload) => {
    setInsights((current) => ({ ...current, [key]: { loading: true } }));
    try {
      const data = await fetchInsights(payload);
      setInsights((current) => ({ ...current, [key]: { data } }));
      refreshUsage();
    } catch (error) {
      setInsights((current) => ({ ...current, [key]: { error: error.message } }));
    }
  };

  const basePayload = () => ({
    departure: settings.departure.trim().toUpperCase(),
    adults: Number(settings.adults),
    currency: settings.currency,
  });

  const checkRoute = (event) => {
    event.preventDefault();
    checkInsight('route', {
      ...basePayload(),
      arrival: route.arrival.trim().toUpperCase(),
      outboundDate: route.outboundDate,
      returnDate: route.returnDate,
    });
  };

  const stopSearch = () => {
    controller?.abort();
    setIsSearching(false);
    setNotice('Cautarea a fost oprita.');
  };

  return (
    <main className="app-shell">
      <section className="search-panel">
        <div className="brand-row">
          <div className="brand-mark"><Plane size={24} /></div>
          <div>
            <h1>FlyCheck</h1>
            <p>Instrument intern Andern pentru identificarea rapidă a tarifelor minime și a ofertelor sub media pieței.</p>
          </div>
        </div>

        <form onSubmit={runSearch} className="controls">
          <label>
            Plecare
            <input
              value={settings.departure}
              onChange={(event) => update('departure', event.target.value)}
              maxLength={24}
              placeholder="OTP, CLJ, TSR sau oras"
            />
          </label>

          <div className="field-grid">
            <label>
              <span><Users size={16} /> Adulți</span>
              <input type="number" min="1" max="9" value={settings.adults} onChange={(event) => update('adults', event.target.value)} />
            </label>
            <label>
              <span><CircleDollarSign size={16} /> Preț maxim</span>
              <input type="number" min="1" value={settings.maxPrice} onChange={(event) => update('maxPrice', event.target.value)} />
            </label>
          </div>

          <label>
            Moneda
            <select value={settings.currency} onChange={(event) => update('currency', event.target.value)}>
              <option>EUR</option>
              <option>USD</option>
              <option>RON</option>
              <option>GBP</option>
            </select>
          </label>

          <div className="duration-group" aria-label="Numar de nopti variabil">
            <span><CalendarDays size={16} /> Numar de nopti</span>
            {durationOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                className={settings.travelDurations.includes(option.value) ? 'toggle active' : 'toggle'}
                onClick={() => toggleDuration(option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.note}</small>
              </button>
            ))}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={settings.allowFallback}
              onChange={(event) => update('allowFallback', event.target.checked)}
              style={{ width: 18, height: 18 }}
            />
            Dacă nu găsește oferte, caută și rute fixe (Bergamo, Roma, Atena, Viena), +4 credite
          </label>

          <div className="actions">
            <button type="submit" disabled={isSearching}>
              <Search size={18} />
              Caută tarife minime
            </button>
            {isSearching && (
              <button type="button" className="ghost" onClick={stopSearch}>
                <X size={18} />
                Stop
              </button>
            )}
          </div>
        </form>

        <div className="usage-panel">
          <div className="usage-header">
            <span>SerpApi quota</span>
            <button type="button" className="icon-button" onClick={refreshUsage} disabled={isUsageLoading} title="Actualizeaza quota">
              <RefreshCcw size={16} />
            </button>
          </div>

          <div className="usage-grid">
            <div>
              <strong>{usage ? usage.hourLeft : '-'}</strong>
              <span>ramase ora</span>
            </div>
            <div>
              <strong>{usage ? usage.monthLeft : '-'}</strong>
              <span>ramase luna</span>
            </div>
          </div>

          <p>{usageNotice}</p>
          <small>O căutare consumă cel mult {searchCost} credite; căutările repetate în 12 ore vin din cache, gratuit.</small>
          {usage && (
            <small>
              Mai incap aproximativ {Math.floor(usage.monthLeft / searchCost)} cautari ca aceasta luna asta.
            </small>
          )}
        </div>
      </section>

      <section className="results-panel">
        <div className="results-header">
          <div>
            <p className="eyebrow">Urmatoarele 12 luni</p>
            <h2>Tarife minime sub {formatMoney(Number(settings.maxPrice), settings.currency)}</h2>
          </div>
          <div className="count-pill">{visibleFlights.length}</div>
        </div>

        <form className="route-check" onSubmit={checkRoute}>
          <p className="eyebrow">Verifică o rută anume față de normal (1 credit)</p>
          <div className="route-grid">
            <input
              value={route.arrival}
              onChange={(event) => setRoute((current) => ({ ...current, arrival: event.target.value }))}
              maxLength={3}
              placeholder="Destinație: BGY, MXP, FCO..."
              required
            />
            <input
              type="date"
              value={route.outboundDate}
              onChange={(event) => setRoute((current) => ({ ...current, outboundDate: event.target.value }))}
              required
            />
            <input
              type="date"
              value={route.returnDate}
              onChange={(event) => setRoute((current) => ({ ...current, returnDate: event.target.value }))}
              required
            />
            <button type="submit" disabled={insights.route?.loading}>Verifică</button>
          </div>
          <small>Pleacă din {settings.departure || '-'}, pentru {settings.adults} adulți, în {settings.currency}.</small>
          <InsightBox insight={insights.route} />
        </form>

        <div className="notice">
          <span>{notice}</span>
          {progress && <strong>{progress.completed}/{progress.total}</strong>}
        </div>

          {visibleFlights.length > 0 && (
            <p className="market-note">
              {belowAverageCount
                ? `${belowAverageCount} oferte sunt sub prețul mediu afișat de Google Flights.`
                : 'Nicio ofertă nu are momentan un preț mediu comparabil disponibil.'}
            </p>
          )}

        <div className="flight-list">
          {visibleFlights.map((flight) => {
            const nights = getNights(flight);
            const savings = flight.averagePrice ? flight.averagePrice - flight.price : null;
            const isBelowAverage = savings && savings > 0;

            return (
              <article className="flight-card" key={flight.id}>
                <div className="price-block">
                  <span>Preț minim</span>
                  <strong>{formatMoney(flight.price, flight.currency)}</strong>
                  <span>{settings.adults} adulți</span>
                </div>
                <div className="flight-main">
                  <h3>{flight.destination}{flight.airport ? ` (${flight.airport})` : ''}</h3>
                  <p>{flight.country} - {flight.airline}</p>
                  <div className="meta-row">
                    <span><CalendarDays size={15} /> {formatDateRange(flight.outboundDate, flight.returnDate)}</span>
                    {nights && <span>{nights} nopti</span>}
                  </div>
                  {flight.averagePrice && (
                    <div className={isBelowAverage ? 'market-comparison positive' : 'market-comparison'}>
                      <span>Preț mediu: {formatMoney(flight.averagePrice, flight.currency)}</span>
                      {isBelowAverage && <strong>Sub medie cu {formatMoney(savings, flight.currency)}</strong>}
                    </div>
                  )}
                  {flight.airport && flight.outboundDate && flight.returnDate && !insights[flight.id] && (
                    <button
                      type="button"
                      className="insight-button"
                      onClick={() => checkInsight(flight.id, {
                        ...basePayload(),
                        arrival: flight.airport,
                        outboundDate: flight.outboundDate,
                        returnDate: flight.returnDate,
                      })}
                    >
                      Cât e față de normal? (1 credit)
                    </button>
                  )}
                  <InsightBox insight={insights[flight.id]} />
                </div>
                <div className="link-stack">
                  <a className="open-link" href={flight.bookingUrl} target="_blank" rel="noreferrer" title="Deschide zborul in Google Flights">
                    <ChevronRight size={22} />
                  </a>
                  <a className="secondary-link" href={flight.exploreUrl} target="_blank" rel="noreferrer">
                    Explore
                  </a>
                </div>
              </article>
            );
          })}

          {!visibleFlights.length && (
            <div className="empty-state">
              <Globe2 size={30} />
              <h3>Nimic sub buget inca</h3>
              <p>Mareste pretul maxim, schimba numarul de nopti sau incearca alt aeroport de plecare.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
