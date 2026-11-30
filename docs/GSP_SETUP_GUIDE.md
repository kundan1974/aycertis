# Aycertis Indian Government, GSTIN Autofill & NIC e-Way Bill Setup Guide

Aycertis ships with **two tiers of Indian Government integration** built in from Day 1:

1. **Zero-Cost / Immediate Features (work out-of-the-box with `.env` left blank):**
   - **GSTIN Format + Official Mod-36 Checksum Validation**: Instantly catches typos, extracts the 2-digit GST State Code, State Name, PAN, and Entity Type (Company, Partnership, Trust, Proprietor).
   - **India Post PIN Code Autofill**: Clicking **PIN Lookup** on Customers, Manufacturers, or Company Profile fetches City, District, State Name, and 2-digit GST State Code directly from `api.postalpincode.in`.
   - **RBI / Razorpay IFSC Autofill**: Clicking **IFSC Lookup** on Company Profile or HR Employee Bank Details fetches Bank Name, Branch, City, and State from `ifsc.razorpay.com`.
   - **Official NIC e-Way Bill v1.03 JSON Export (Free)**: On any Invoice, click **e-Way Bill → Download NIC JSON**, then upload that JSON directly on `https://ewaybillgst.gov.in` (**e-Waybill → Generate Bulk**) to receive an official 12-digit EWB number at **₹0 API cost**, and record it back in Aycertis.
   - **CDSCO / ONDLS Drug License Verification Link**: 1-click shortcut (`https://statedrugs.gov.in/`) next to every customer and manufacturer Drug License number.

2. **Live Automated GSP Features (activate automatically once you fill in `.env`):**
   - **Live GSTIN Taxpayer Autofill**: Entering a 15-character GSTIN and clicking **Fetch** autofills the customer/manufacturer's official **Legal Name**, **Trade Name**, **Registered Principal Address**, **City**, **PIN Code**, and **Active/Cancelled Status** from GSTN.
   - **1-Click Live e-Way Bill Generation**: Clicking **Generate Live via GSP** inside the Invoice e-Way Bill modal submits the NIC v1.03 payload directly to NIC via your GSP and saves the official **12-digit e-Way Bill Number**, **Generated Date**, and **Valid Upto** timestamp onto the printable GST Tax Invoice.

---

## Which `.env` Variables Do You Need?

Your `.env` file already contains these blank placeholders:

```dotenv
GSP_PROVIDER=
GSP_ENV=sandbox

# Option A: MasterGST (https://mastergst.com)
GSP_CLIENT_ID=
GSP_CLIENT_SECRET=
GSP_EMAIL=

# Option B: Sandbox.co.in (https://dashboard.sandbox.co.in)
GSP_API_KEY=
GSP_API_SECRET=

# NIC e-Way Bill GSP Sub-user (https://ewaybillgst.gov.in -> Registration -> For GSP)
EWB_USERNAME=
EWB_PASSWORD=
```

> **Security Note:** Never commit `.env` to Git. Keep `chmod 600 .env` in production and store credentials in your secret manager when deploying.

---

## Step 1: Choose & Register with a GSP (for Live GSTIN Autofill + e-Way Bill API)

The Indian Government (GSTN / NIC) does **not** grant direct API keys to individual businesses; instead, software connects through an authorized **GST Suvidha Provider (GSP)**. Aycertis natively supports two popular GSPs out-of-the-box — choose **either Option A or Option B**:

### Option A: MasterGST (`GSP_PROVIDER=mastergst`)
1. Go to [https://mastergst.com](https://mastergst.com) (or their Developer API portal at [https://developers.mastergst.com](https://developers.mastergst.com)) and click **Sign Up / Get API Access**.
2. Create an account using your company email (this email becomes `GSP_EMAIL`).
3. Verify your email/mobile and log into the **MasterGST Developer Dashboard**.
4. Navigate to **API Credentials / Applications**:
   - Copy **Client ID** → paste into `GSP_CLIENT_ID=` in `.env`.
   - Copy **Client Secret** → paste into `GSP_CLIENT_SECRET=` in `.env`.
   - Set `GSP_EMAIL=` to the exact registered MasterGST account email.
5. Set `GSP_PROVIDER=mastergst` and `GSP_ENV=sandbox` while testing.
6. When ready to go live, activate a paid GST + e-Way Bill API subscription on MasterGST, replace the sandbox Client ID/Secret with your production keys, and change `GSP_ENV=production`.

### Option B: Sandbox.co.in (`GSP_PROVIDER=sandbox`)
1. Go to [https://dashboard.sandbox.co.in](https://dashboard.sandbox.co.in) and sign up for a business developer account.
2. Complete KYC / business verification (PAN + GSTIN of your pharma company) to unlock GST & e-Way Bill APIs.
3. In the left sidebar, open **API Keys** (choose the **Test** tab first, then **Live** when going to production):
   - Copy **API Key** (`key_test_...` or `key_live_...`) → paste into `GSP_API_KEY=` in `.env`.
   - Copy **API Secret** (`secret_test_...` or `secret_live_...`) → paste into `GSP_API_SECRET=` in `.env`.
4. Set `GSP_PROVIDER=sandbox` and `GSP_ENV=sandbox` (change to `GSP_ENV=production` when using `key_live_...`).

---

## Step 2: Create Your NIC e-Way Bill API Sub-User (`EWB_USERNAME` & `EWB_PASSWORD`)

> You can skip Step 2 if you only want **GSTIN autofill** right now. You need Step 2 only for **1-click Live e-Way Bill generation**.

1. Ensure your company's real 15-digit **GSTIN**, **City**, and **6-digit PIN Code** are saved in Aycertis under **Billing → Company Profile**.
2. Log in to the official NIC e-Way Bill Portal: [https://ewaybillgst.gov.in](https://ewaybillgst.gov.in) using your company's main GST portal credentials.
3. In the left menu, click **Registration → For GSP**.
4. Verify your registered mobile/email via OTP.
5. Click **Add / New**:
   - **GSP Name**: Select the exact licensed GSP entity provided by MasterGST or Sandbox.co.in (they list their exact NIC GSP name on their dashboard, e.g., *Tera Software Ltd.* / *Vayana Network* / *MasterGST's partner GSP*).
   - **User Name suffix**: Enter a short suffix (e.g., `erp`). NIC will create a full API username like `27AAACA8821B1Z3_erp` — copy the **full** generated username into `EWB_USERNAME=` in `.env`.
   - **Password**: Create a strong password for this API sub-user and copy it into `EWB_PASSWORD=` in `.env`.
6. Click **Add** to activate the GSP sub-user on NIC.

> **Important:** Do **not** put your main `ewaybillgst.gov.in` portal login password into `EWB_PASSWORD`. Always use the dedicated **GSP API sub-user** created in **Registration → For GSP**.

---

## Step 3: Restart Django & Verify Inside Aycertis

1. Save `.env` and restart the Django backend server:
   ```bash
   ./venv/bin/python manage.py runserver 8000
   ```
2. Open **Billing** in Aycertis (`/billing`):
   - In the top-right header, the status pill will automatically switch from **`NIC JSON Mode (Free)`** to **`Live GSP: mastergst (sandbox)`** (or `production`).
   - You can also check `GET /api/billing/gov/status/` (while authenticated) — it reports `gstin_live_enabled`, `eway_bill_live_enabled`, and any missing `.env` keys without ever exposing secrets.
3. Test **GSTIN Autofill**:
   - Open **Partners → + Add Customer**, type a valid 15-character GSTIN, and click **Fetch**.
   - Legal Name, Trade Name, Address, City, PIN Code, and GST State Code will auto-populate.
4. Test **e-Way Bill Generation**:
   - Open **Billing → Invoices**, click **e-Way Bill** on any active invoice (mandatory under GST law for consignments ≥ ₹50,000).
   - Enter Transporter / Vehicle Number / Distance (km), then click **Generate Live via GSP** (or **Download NIC JSON (Free)** if you haven't subscribed to a GSP yet).

---

## Free Workflow While Waiting for GSP Subscription

Until you purchase a GSP plan, you still get full GST & e-Way Bill compliance with zero API fees:

1. In **Partners**, enter the customer's **GSTIN** and click **Fetch** → Aycertis validates the Mod-36 checksum and autofills the **State Code** and **State Name**.
2. Enter the 6-digit **PIN Code** and click **PIN Lookup** → Aycertis autofills **City**, **State Name**, and **GST State Code** via India Post.
3. In **Billing → Invoices**, click **e-Way Bill**, fill in the vehicle/transporter details, and click **Download NIC JSON (Free)**.
4. Upload that downloaded `.json` file on [https://ewaybillgst.gov.in](https://ewaybillgst.gov.in) (**e-Waybill → Generate Bulk**).
5. Paste the generated 12-digit EWB number into **Record Portal EWB #** in Aycertis — it is saved with an audit trail and prints automatically on the **GST Tax Invoice**.
