# FlyCheck

Aplicatie web interna pentru cautarea destinatiilor si zborurilor flexibile prin SerpApi Google Flights.

## Productie

- URL final: `https://flight.andern.engineering`
- Hosting: Vercel
- Acces: HTTP Basic Auth, inclusiv pentru endpoint-urile `/api`
- Repository: `https://github.com/plex015/20260623-flycheck`

## Variabile Vercel

```text
SERPAPI_KEY=...
SITE_USERS=utilizator1:parola1,utilizator2:parola2
```

Foloseste parole lungi, unice, fara virgula sau doua puncte. Variabilele trebuie definite pentru mediul Production si nu se salveaza in Git.

## Publicare

Orice commit pe ramura `main` poate declansa publicarea proiectului Vercel conectat. Domeniul `flight.andern.engineering` se adauga proiectului in Vercel, apoi se configureaza in DNS conform valorii afisate de Vercel.

## Verificare

```bash
npm install
npm run build
```
