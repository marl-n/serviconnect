# ServiConnect — Developer Guide

## What's in this scaffold

| Package | Purpose | Port |
|---|---|---|
| `backend/` | NestJS REST API, Prisma ORM, JWT auth, all business logic | 3000 |
| `frontend-web/` | Next.js 14 business dashboard + admin | 3001 |
| `mobile/` | React Native (Expo) customer + business app | Expo Go |

---

## Step 1 — Set up your local database

```bash
# Install PostgreSQL locally or use Supabase free tier
# Then create the database:
psql -U postgres -c "CREATE DATABASE serviconnect;"

cd backend
cp .env.example .env        # fill in DATABASE_URL
pnpm install
npx prisma migrate dev --name init
npx prisma db seed          # creates 15 categories + admin user
```

## Step 2 — Run the backend

```bash
cd backend
pnpm dev
# → http://localhost:3000
# → http://localhost:3000/api  (Swagger UI)
```

In dev mode, OTP codes are logged to the server console — no Twilio needed yet.

## Step 3 — Run the web dashboard

```bash
cd frontend-web
cp .env.example .env.local
pnpm install
pnpm dev
# → http://localhost:3001
```

## Step 4 — Run the mobile app

```bash
cd mobile
pnpm install
npx expo start
# Scan QR code with Expo Go (iOS/Android)
```

---

## Key API endpoints (Phase 1)

```
POST  /api/v1/auth/otp/send          Send OTP to phone
POST  /api/v1/auth/otp/verify        Verify OTP → get JWT
GET   /api/v1/auth/me                Get current user

GET   /api/v1/search?q=paving&lat=..&lng=..   Search businesses
GET   /api/v1/search/categories      All service categories
GET   /api/v1/search/autocomplete?q= Search suggestions

GET   /api/v1/businesses/:slug       Public business profile
POST  /api/v1/businesses             Create business (auth required)
PATCH /api/v1/businesses/:id         Update business
GET   /api/v1/businesses/me/profile  My business
GET   /api/v1/businesses/me/dashboard Dashboard stats

POST  /api/v1/leads                  Customer sends quote request
GET   /api/v1/leads/my               Customer's sent leads
GET   /api/v1/leads/business/:id     Business lead inbox
POST  /api/v1/leads/:id/quote        Business sends quote
POST  /api/v1/leads/quotes/:id/accept Customer accepts quote

GET   /api/v1/reviews/business/:id   Business reviews
POST  /api/v1/reviews                Submit review
```

---

## Build order (recommended)

### Week 1–2: Core auth + businesses
- [ ] Run migrations, seed categories
- [ ] Test `POST /auth/otp/send` and `POST /auth/otp/verify` in Swagger
- [ ] Create your first business via `POST /businesses`
- [ ] Open `GET /businesses/:slug` and confirm it returns

### Week 3–4: Search
- [ ] Test `GET /search?q=paving` — returns empty until you add businesses
- [ ] Add `lat` and `lng` params to test geo filtering
- [ ] Build the mobile `SearchScreen` — wire it to the API
- [ ] Test category filter chips

### Week 5–6: Leads + quotes
- [ ] Post a test lead via Swagger
- [ ] Check business lead inbox
- [ ] Send a quote, accept it — confirm status changes
- [ ] Wire up the web dashboard lead inbox page

### Week 7–8: Payments
- [ ] Create Stripe products for Starter/Pro/Enterprise plans
- [ ] Add subscription plan IDs to `.env`
- [ ] Implement `POST /subscriptions/checkout` (Stripe Checkout Session)
- [ ] Add Stripe webhook handler for `customer.subscription.*` events

### Week 9–10: Reviews + verification
- [ ] Wire review submission on mobile after completed jobs
- [ ] Build admin verification queue (approve/reject business docs)

---

## Adding Stripe subscriptions (Phase 1 payments)

```typescript
// In a new SubscriptionsService:
async createCheckoutSession(businessId: string, plan: SubscriptionPlan) {
  const priceId = {
    STARTER: process.env.STRIPE_PRICE_STARTER,
    PRO: process.env.STRIPE_PRICE_PRO,
    ENTERPRISE: process.env.STRIPE_PRICE_ENTERPRISE,
  }[plan];

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${process.env.FRONTEND_URL}/dashboard/billing?success=1`,
    cancel_url: `${process.env.FRONTEND_URL}/dashboard/billing`,
    metadata: { businessId },
  });

  return { url: session.url };
}
```

---

## File upload setup (AWS S3)

```typescript
// In UploadsService (Phase 2 — stub exists already):
// 1. Create S3 bucket in af-south-1 region
// 2. Set CORS policy on bucket to allow your domain
// 3. Use presigned URLs — backend generates URL, mobile uploads directly to S3
//    This avoids routing large files through your server.

const command = new PutObjectCommand({ Bucket: process.env.AWS_S3_BUCKET, Key: `businesses/${businessId}/${filename}` });
const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
// Return presignedUrl to client → client PUTs the file directly
```

---

## Push notifications setup

The code is done: the backend sends every in-app notification as a phone push through Expo's push service (`backend/src/notifications/push.service.ts`), and the app registers the device after sign-in (`mobile/src/services/push.ts`). Before a push reaches a real phone, finish the steps below.

### 1. Firebase (Android)

Expo relays Android pushes through Firebase Cloud Messaging, so the app needs a Firebase project.

1. In the [Firebase console](https://console.firebase.google.com), create a project and add an Android app with the package name `com.loca.serviconnect` (from `mobile/app.json`).
2. Download `google-services.json` into `mobile/`. It is gitignored, because it contains a Google API key that GitHub's secret scanning flags. `mobile/app.config.js` points the app at it locally, and EAS builds read it from a file variable. Upload it once:
   ```bash
   cd mobile
   eas env:set --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret --environment preview --environment production --non-interactive
   ```
   Optionally, restrict that key in Google Cloud Console → APIs & Services → Credentials to the Android app `com.loca.serviconnect` and the build's SHA-1 fingerprint (`eas credentials` shows the fingerprint).
3. In Firebase, go to **Project settings → Service accounts → Generate new private key**. This JSON **is** a secret: never commit it (`.gitignore` blocks the default `*firebase-adminsdk*.json` name). Upload it to EAS with `eas credentials` → Android → production → Google Service Account → **FCM V1**, then delete the local copy.

### 2. iOS (not configured yet)

iOS needs a paid Apple Developer account, an `ios.bundleIdentifier` in `mobile/app.json`, and an APNs key. `eas credentials` creates the key when you run an iOS build.

### 3. Backend

- Nothing is required: pushes go to `https://exp.host/--/api/v2/push/send`, which accepts requests without a key.
- Optional: turn on **Enhanced push security** in the Expo dashboard and set `EXPO_ACCESS_TOKEN` in `backend/.env`, so only your backend can send to your app's tokens.
- The server must be able to make outbound HTTPS requests to `exp.host`.

### 4. Build the app for a physical device

- **Expo Go cannot test push.** Android Expo Go has no remote push since SDK 53, so the app skips registration there (it logs `[push] skipped`). iOS Expo Go is unreliable for it as well.
- Push does not work on emulators without Google Play services, or on the iOS simulator. Use a real phone.
- Build an installable APK with `cd mobile && eas build --profile preview -p android`, then install it from the link EAS gives you. The `development` profile also needs `expo-dev-client`, which is not installed.
- Set `EXPO_PUBLIC_API_URL` in the EAS environment for the `preview` profile (`.env` is not uploaded). The phone has to reach that URL. Release builds block plain `http://` by default, so use an HTTPS address, such as a tunnel to your local backend or a deployed server.

### 5. Test on the phone

Use two accounts: a customer, and a business set up for the right sub-category and town. A second phone, or requests sent through Swagger, can play the customer.

1. Sign in as the business. Accept the permission prompt, then check that a `PushToken` row appears for that user.
2. Create a matching service request as the customer. The business should get a **New lead** push with the app in the foreground (shown as a banner, and the feed reloads), in the background, and with the app closed.
3. Tap the push. The app should open straight to that lead, including when the tap launches the app from closed.
4. Unlock and quote as the business. The customer's phone should get **… is interested** and then a new-quote push, and tapping either opens **My Quotes**.
5. Accept the quote. The business should get **Your quote was accepted**, and any other quoting businesses should get **Quote not selected**.
6. Log out on the business phone. Its `PushToken` row should disappear, and no more pushes should arrive.
7. Uninstall the app and trigger another lead. The backend logs nothing fatal, and after Expo reports `DeviceNotRegistered` the stale token is deleted.

If nothing arrives, check the backend log for `[PushService]` warnings, and use [expo.dev/notifications](https://expo.dev/notifications) to send a test push straight to the device's token.

**Not built yet:** the backend does not check Expo's delivery receipts, so failures that FCM or APNs report after Expo accepts a push are not logged.

---

## Shipping app changes without a rebuild (OTA updates)

Builds made after the EAS Update setup check for a newer JavaScript bundle each time they start. The phone downloads the update on launch and applies it on the next launch, so close and reopen the app twice to see it.

**Publish an update** (screen, logic or style changes):
```bash
cd mobile
npx eas-cli update --channel preview --environment preview --message "Fix back button on lead detail"
```
- `--channel preview` reaches APKs built with the `preview` profile.
- `--environment preview` is required. `EXPO_PUBLIC_API_URL` is baked into the update when it is published, so without this flag the local `mobile/.env` address ships to the phones and they lose the backend.

**When you need a new build instead:**
- you add or upgrade a package with native code (`npx expo install` of an `expo-*` or `react-native-*` module)
- you change config plugins, permissions or anything else in `app.json` beyond JavaScript
- in those cases, bump `version` in `mobile/app.json` (e.g. `1.0.0` → `1.1.0`) and run `eas build`. The runtime version follows `version`, so updates for the new version only reach builds that have the matching native code, and older installs keep their last compatible update.

**Undo a bad update:** run `npx eas-cli update:rollback` and choose the update to roll back, or publish a fixed update on top of it.

---

## Modules still to build (Phase 2)

| Module | File location | Description |
|---|---|---|
| Uploads | `backend/src/uploads/` | S3 presigned URLs for photos + voice notes |
| Admin | `backend/src/admin/` | Verification queue, user management |
| Messaging | `backend/src/messages/` | In-app message thread per lead |
| Subscriptions | `backend/src/subscriptions/` | Stripe checkout + webhook handler |
| Ads | `backend/src/ads/` | Boost budget management + daily reset cron |

---

## Environment notes

- `NODE_ENV=development` → OTP codes log to console, no SMS sent. Safe to test locally.
- All prices stored in **ZAR cents** (R100 = 10000 in the database). Divide by 100 to display.
- Slugs are auto-generated on business creation from the business name + timestamp suffix.
- The `ratingAvg` and `reviewCount` on `Business` are denormalised — updated automatically when a review is created/deleted.
