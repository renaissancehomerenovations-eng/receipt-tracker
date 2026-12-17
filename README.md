# Receipt tracker

A phone-friendly web app for Renaissance Home Renovations. The crew photographs receipts, or adds purchases that came without one, and the office marks each purchase logged once it's entered in accounting.

- Crew sign in with a shared **crew code**. The office signs in with a separate **office code**.
- Each purchase records date, store, amount, last 4 of the card, card account (Green, Spark, Silver, or whatever you set) and PO or job name.
- Office view: unlogged / logged / all, totals per card account, filters, CSV download, mark logged one at a time or all at once.
- Office settings: rename, add and archive card accounts, list each account's cards by last 4, and change the codes.
- English and Spanish.

Runs on Vite + Firebase (Firestore, Storage, anonymous Auth) and deploys on Vercel.

## One-time setup

### 1. Create a Firebase project
1. Go to https://console.firebase.google.com and click **Create a project**. Name it something like `renaissance-receipts`. Google Analytics can be turned off.
   *Use a new project, not the scheduler's. This app's security rules would replace the scheduler's rules.*
2. Click **Upgrade** and choose the **Blaze (pay as you go)** plan. Google requires it for photo storage. A crew this size should stay inside the free allowance, so expect pennies a month or nothing. You can set a budget alert of something like $5.
3. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
4. **Build → Firestore Database → Create database**. Choose location `nam5 (United States)` and **production mode**.
   Open the **Rules** tab, replace everything with the contents of `firestore.rules` from this repo, and click **Publish**.
5. **Build → Storage → Get started**, same location, production mode.
   Open the **Rules** tab, replace everything with the contents of `storage.rules`, and click **Publish**. If it asks to let Storage read Firestore, click **Allow** or **Grant**.
6. **Project settings (gear icon) → General → Your apps → Web (`</>`)**. Register an app called `receipt-tracker`, no hosting. Keep the `firebaseConfig` values on screen for the next step.

### 2. Deploy on Vercel
1. On https://vercel.com click **Add New → Project** and import the `receipt-tracker` GitHub repo. Vercel detects Vite on its own.
2. Before you click Deploy, open **Environment Variables** and add these six, copying each value from the Firebase config:

   | Name | From firebaseConfig |
   |---|---|
   | `VITE_FIREBASE_API_KEY` | apiKey |
   | `VITE_FIREBASE_AUTH_DOMAIN` | authDomain |
   | `VITE_FIREBASE_PROJECT_ID` | projectId |
   | `VITE_FIREBASE_STORAGE_BUCKET` | storageBucket |
   | `VITE_FIREBASE_MESSAGING_SENDER_ID` | messagingSenderId |
   | `VITE_FIREBASE_APP_ID` | appId |

3. Click **Deploy**. Vercel gives you the link.

### 3. First open (you, not the crew)
Open the link yourself first. The app asks you to choose a **crew code** (at least 6 characters) and an **office code** (at least 8). This screen shows only once. After that, you're signed in as the office.

Then go to **Settings**, add the last 4 of each card under Green, Spark and Silver, and click **Save accounts**.

### 4. Give it to the crew
Text them the link and the crew code. On iPhone, open the link in Safari, tap Share, then **Add to Home Screen**. On Android, open it in Chrome, tap ⋮, then **Add to Home screen**.

When someone leaves, change the crew code in **Settings** and send the new code to everyone else.

## Local development
```
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```
