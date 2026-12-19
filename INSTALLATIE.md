# Cleaning: installatie

Een gedeelde schoonmaak-app voor twee telefoons. Het is een web-app (PWA): je opent een link en zet hem op je beginscherm. Hij werkt ook offline.

## 1. Supabase (de gedeelde database)

1. Open je project op [supabase.com](https://supabase.com/dashboard) (regio Europa).
2. **SQL Editor → New query**: plak de hele inhoud van [`supabase/schema.sql`](supabase/schema.sql) en klik **Run**. Opnieuw uitvoeren kan geen kwaad.
3. **Authentication → Sign In / Providers**: zet **Allow anonymous sign-ins** aan en klik Save.
4. **Project Settings → API Keys**: kopieer de **Project URL** en de **publishable key** (begint met `sb_publishable_`). Die mogen in de app staan.
   Deel de **secret key** / **service_role key** nooit, en zet hem nergens in.

## 2. De app koppelen aan Supabase

Zet de URL en de publishable key in het bestand [`.env.production`](.env.production):

```
VITE_SUPABASE_URL=https://jouwproject.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

## 3. Online zetten met GitHub Pages

1. Repository → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Elke wijziging op `main` wordt automatisch gebouwd en gepubliceerd (tabblad **Actions**).
3. De app staat daarna op `https://<github-naam>.github.io/cleaning/`.

Let op: op een gratis GitHub-account werkt Pages alleen voor een openbare repository. Er staan geen geheimen in de code.

## 4. Installeren op Android

1. Open de link in **Chrome** op de telefoon.
2. Tik op **⋮ → Toevoegen aan startscherm** (of **App installeren**).
3. Eerste telefoon: **Create a household**, vul jullie namen in.
4. Ga naar **Settings → Copy invite link** en stuur de link naar de tweede telefoon.
5. Tweede telefoon: open de link, **Join household**, kies je naam.

Optioneel: zet in Settings een PIN op je profiel, zodat niemand per ongeluk het verkeerde profiel kiest.

## Hoe het werkt

- **Inloggen**: elke telefoon logt automatisch anoniem in. Toegang tot het huishouden gaat via de uitnodigingscode (10 tekens). De database laat alleen telefoons die met die code zijn toegetreden jullie gegevens zien.
- **Herhaling**: volgende keer = datum waarop het echt gedaan is + interval. Ook bij vroeg afvinken.
- **Offline**: wijzigingen worden op de telefoon bewaard en verstuurd zodra er weer internet is. Hebben jullie allebei offline dezelfde taak afgevinkt, dan blijven beide bewaard en vraagt de app "Count once" of "Keep both". Hebben jullie tegelijk hetzelfde veld aangepast, dan wordt de laatste bewaard en kun je kiezen voor de andere waarde.
- **Back-up**: Settings → Export all data (JSON).

## Ontwikkelen

```
npm install
npm run dev          # lokaal
npx vitest run       # unit tests
```

Database- en twee-telefoon-tests (lokaal, zonder echte Supabase): zie `tests/local/` en `tests/e2e/two-phones.mjs`.
