# Reporte de campañas — Google Ads + Meta + HubSpot

Dashboard que se actualiza solo (cron diario) y muestra spend, leads, CPL,
y el cruce con la calidad de esos leads en HubSpot (meetings, no-shows,
calificados).

## Cómo está armado

- **Next.js** corriendo en Vercel (frontend + API routes).
- Un **cron job de Vercel** (`/api/cron/sync`) pega todos los días a las
  3 APIs, cruza los datos, y guarda el resultado en **Upstash Redis**
  (base de datos gratis que se conecta desde el Marketplace de Vercel).
- El dashboard (`/`) simplemente lee ese último resultado guardado — no
  pega a las APIs en cada visita, así que carga rápido.
- Hay un botón "Actualizar ahora" que fuerza una sync fuera del horario
  del cron.

## 1. Conseguir las credenciales

### Google Ads
1. Necesitás una cuenta de **Google Ads API developer token**:
   Herramientas y configuración → Configuración → Centro de la API en tu
   cuenta de Google Ads (o la de la MCC si administrás varias cuentas).
2. Creá credenciales OAuth2 en [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   (tipo "Desktop app"), habilitá la Google Ads API.
3. Generá un **refresh token** una vez corriendo el flujo OAuth con scope
   `https://www.googleapis.com/auth/adwords` (hay scripts listos tipo
   `google-ads-api` npm package con un helper de auth, o el script oficial
   de Google).
4. `GOOGLE_ADS_CUSTOMER_ID` es el ID de la cuenta sin guiones (ej.
   `1234567890`). Si tu cuenta cuelga de una MCC, completá también
   `GOOGLE_ADS_LOGIN_CUSTOMER_ID` con el ID de la MCC.

### Meta Ads
1. Creá una app en [developers.facebook.com](https://developers.facebook.com/apps)
   con el producto **Marketing API**.
2. Generá un **token de acceso de larga duración** (60 días) para un
   usuario de sistema con permiso `ads_read` sobre tu cuenta publicitaria.
   Recomendado: usar un usuario de sistema en Business Manager para que el
   token no expire cuando alguien cambie su contraseña.
3. `META_AD_ACCOUNT_ID` va con el prefijo `act_`, ej. `act_1234567890`.

### HubSpot
1. En HubSpot: Configuración → Integraciones → Apps privadas → crear una
   (o usar una existente) con estos scopes:
   - `crm.objects.contacts.read` (esto también cubre leer los meetings
     asociados a un contacto — HubSpot no tiene un scope separado para
     meetings como objeto de engagement)
   - `crm.objects.deals.read`
   - `crm.schemas.deals.read` (para poder listar los dealstages, ver más abajo)
2. Copiá el token (`pat-...`).
3. Cargá `HUBSPOT_AD_ID_PROPERTY` con el nombre **interno** de la
   propiedad donde guardan el ad que originó el contacto — en tu caso es
   el **UTM term**, así que confirmá el nombre interno exacto
   (Configuración → Propiedades → Contactos → abrí la propiedad → el
   nombre interno aparece debajo del label visible; probablemente sea
   `utm_term`, pero puede variar).

   **Importante:** como el UTM term guarda el *nombre* del ad como texto
   (no un ID), el cruce con Meta/Google se hace comparando ese texto
   contra el nombre del ad en la plataforma correspondiente (ignorando
   mayúsculas/minúsculas y espacios de más). Para que matchee bien, el
   UTM term tiene que coincidir con el nombre real del ad tal cual está
   en Meta Ads Manager / Google Ads — si en Meta usás el parámetro
   dinámico `{{ad.name}}` en la URL, esto ya funciona solo. Si el UTM lo
   cargan a mano y no coincide exactamente con el nombre del ad, esos
   leads van a caer en "sin match".
4. **Cómo se calcula la calidad del lead — ya confirmado con tu cuenta real:**
   - **Meeting booked** = el contacto tiene al menos un `meeting`
     asociado.
   - **No-show** = alguno de esos meetings tiene `hs_meeting_outcome =
     NO_SHOW`, **o** alguno de los deals asociados está en el dealstage
     `NO SHOW` (`HUBSPOT_NO_SHOW_DEAL_STAGE`, ya identificado en tu
     cuenta como `1393162821`) — esta segunda señal es la que realmente
     usa tu equipo de ventas.
   - **Calificado** = algún deal asociado tiene la propiedad
     `HUBSPOT_QUALIFIED_PROPERTY` (`calificado_postdemo`) en el valor
     `HUBSPOT_QUALIFIED_VALUE` (`Si`) — es el campo que carga ventas a
     mano después de cada demo, ya confirmado en tu cuenta. Si en algún
     momento cambian el criterio o agregan otro pipeline, estos 3 valores
     son los que hay que tocar.

## 2. Crear el proyecto en GitHub + Vercel

```bash
cd ads-dashboard
git init
git add .
git commit -m "init"
# creá un repo en GitHub y pusheá
git remote add origin https://github.com/TU_USUARIO/ads-dashboard.git
git push -u origin main
```

Después, en [vercel.com/new](https://vercel.com/new), importá el repo.

## 3. Conectar Upstash Redis

En el dashboard de tu proyecto en Vercel → pestaña **Storage** → **Create
Database** → elegí **Upstash Redis** (marketplace integration, tiene free
tier). Al conectarlo, Vercel completa automáticamente las env vars
`UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` — no hace falta que
las cargues a mano.

## 4. Cargar el resto de las env vars

Project Settings → Environment Variables → cargá todas las de
`.env.example` (Google, Meta, HubSpot, y un `CRON_SECRET` inventado por
vos, ej. corriendo `openssl rand -hex 32`).

## 5. Proteger el dashboard

Es un reporte con data de plata y de tus leads — no lo dejes público.
Project Settings → **Deployment Protection** → activá "Vercel
Authentication" (pide login con cuenta del team) o "Password Protection"
si preferís algo más simple para compartir con gente sin cuenta de
Vercel.

## 6. Primera sync

Una vez deployado, andá a:

```
https://TU-PROYECTO.vercel.app/api/cron/sync?secret=TU_CRON_SECRET
```

Eso corre la primera sincronización a mano. Después el cron configurado
en `vercel.json` corre solo todos los días a las 9:00 UTC (6:00 AM
Argentina) — cambiá el horario en `vercel.json` si querés otro.

## Ajustar qué cuenta como "lead"

- **Google Ads**: usa `metrics.conversions` a nivel de anuncio. Si tenés
  configuradas varias acciones de conversión (leads + otras cosas), vas a
  querer filtrar en `lib/googleAds.ts` por la conversión específica de
  "lead" en vez de sumar todas.
- **Meta**: en `lib/metaAds.ts` se suman las actions de tipo `lead`,
  `offsite_conversion.fb_pixel_lead` y `onsite_conversion.lead_grouped`.
  Ajustá esa lista según cómo esté configurado tu pixel/formularios.

## Extender esto

Ideas para sumar después, una vez que esto esté corriendo:
- Guardar un snapshot diario en vez de sobreescribir `dashboard:latest`,
  para poder graficar tendencia semana a semana (ya está la estructura
  para esto, solo falta guardar con key `dashboard:YYYY-MM-DD`).
- Trackear todo el funnel hasta "cliente ganado" (hoy llega hasta
  "calificado" según el dealstage que definas).
- Alertas automáticas (ej. email/Slack) si el CPL de algún ad se dispara.
