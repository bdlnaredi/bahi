# Bahi: your TallyPrime books on your phone

Bahi is a free, self-hosted alternative to apps like Credflow and Livekeeping. **Bahi Sync** on your Tally PC copies your books to your own server, such as Unraid. You then open them in the Android app or in a browser on any phone or computer.

You can:
- see ledgers, vouchers, bill-wise dues, stock, GST and reports;
- share Tally-style PDFs on WhatsApp;
- send customers their own ledger link and a UPI payment request;
- enter receipts, payments, orders, sales, purchases, notes, stock journals, new parties and new stock items from the phone.

Bahi never deletes or changes anything in Tally.

<table>
<tr>
<td><img src="docs/images/home.png" width="230" alt="Home screen"></td>
<td><img src="docs/images/ledger.png" width="230" alt="Party ledger"></td>
<td><img src="docs/images/dues-bills.png" width="230" alt="A party's pending bills"></td>
<td><img src="docs/images/voucher.png" width="230" alt="Voucher view"></td>
</tr>
</table>

On a computer, Bahi switches to a wide layout with a menu down the left:

<img src="docs/images/desktop-ledger.png" width="720" alt="A party ledger on a computer: balance card, Statement and Pending bills tabs, monthly figures">

*Screenshots use made-up demo data.*

## Install

1. **Server:** on Unraid, open the **Apps** tab, search for **bahi** and click **Install**. Set an app password and a sync token. Any other Docker host works too: see the [installation guide](docs/INSTALL.md#option-b-docker-compose-compose-manager-plugin).
2. **Tally PC:** run [BahiSync-Setup.exe](https://github.com/bdlnaredi/bahi/releases/download/windows/BahiSync-Setup.exe), then enter the server address and the sync token. Turn on Tally's data server (port 9000) first.
3. **Phone:** install [Bahi.apk](https://github.com/bdlnaredi/bahi/releases/download/android/Bahi.apk), or open the server address in Chrome and add it to the home screen.

To reach Bahi away from home, use Cloudflare Tunnel or Tailscale. The **[installation guide](docs/INSTALL.md)** goes through every step, and the **[user guide](docs/USING.md)** explains each screen.

## What you get

### Your books
- **Home:** what you'll receive, what you owe, cash, bank, stock value and sales at a glance.
- **Sales by day, week or month:** the steps follow the period you pick. Tap a day to see its bills.
- **Ledgers:** sort by name, balance or recent activity. Each ledger opens on a balance card that says what it means ("You will receive", "You owe"), with **Statement** and **Pending bills** on separate tabs. Share, WhatsApp or call from there.
- **Colours that mean something:** in a party's ledger, Dr is red and Cr green. In bank and cash accounts they swap, so money in is green and money out or an overdraft is red.
- **Vouchers:** search by party, number, amount or narration. Each opens as an invoice with items, GST, bill references and narration.
- **Dues:** bill-wise receivables and payables with ageing (0-30, 31-60, 61-90 and 90+ days), plus interest on overdue bills.
- **Follow-up list:** overdue customers, with your notes and promised payment dates.
- **Stock:** quantity, rate and value, item movements for any period, and stock by godown.
- **Reports:**
  - Balance Sheet and Profit & Loss in Tally's own layout;
  - Day Book;
  - group summary;
  - cash and bank book.
- **Bank reconciliation:** upload a bank statement (Excel or CSV) to see what matches, what the bank hasn't shown yet, and what's missing in Tally.
- **Sales analysis:** customers and items against last year, item margins, and slow-moving stock.
- **Changed in Tally:** vouchers edited, cancelled or deleted in Tally after Bahi had them, with exactly what changed, and a Telegram alert.
- **Excel downloads** of ledgers, vouchers, dues and analysis.
- **Several companies:** every company open in Tally. Tap the company name to switch.

### Sharing with customers
- **PDFs like TallyPrime prints:**
  - Tax Invoice, with the full invoice number, the GST summary exactly as Tally has it, the e-invoice QR and an e-way bill page;
  - Receipt, Payment and Journal vouchers;
  - Ledger Account.
- **Your logo and signature** on the PDFs (invoices, quotations, vouchers, statements, price lists); a photo of a signature on white paper prints as ink only.
- **WhatsApp statement bot:** customers send "statement" to your WhatsApp number and get their ledger PDF and dues back automatically (Meta's Cloud API, replies only, no provider).
- **Receipts and invoices by email:** each payment and sales invoice emailed to the party with its PDF; customers give or change their email on their customer link.
- **Business web page:** a public home page for your business, plus a privacy policy and a data deletion page (what Meta asks for), with no login needed.
- **CRM:** follow-ups for you and your staff, enquiries (leads) from first call to a new party in Tally, a timeline on every party's ledger (bills, payments, notes, calls, WhatsApp), and a WhatsApp inbox to read and reply to customers from Bahi, and festival greetings (a card with your logo, and a message to each customer in one tap).
- **Customer links:** each party gets a private page with their balance, pending bills, statement and invoices. The link is added whenever you share with them.
- **UPI payment requests:** a link or QR code that opens the customer's UPI app with the amount filled in. Invoices print a pay QR code too. The money goes straight to your bank.
- **WhatsApp payment reminders** that list the overdue bills.
- **Telegram:**
  - a morning summary;
  - alerts for large payments and low stock;
  - ledger lookups: send the bot a party's name, spelt any way.

### Entries from the phone
- **Sales, purchases, receipts, payments, journals, contras, sales and purchase orders, credit and debit notes, delivery and receipt notes, and stock journals,** all from one **Create Entries** list. They go into Tally at the next sync.
- **New stock items:** name, group, unit, HSN, GST rate and barcode.
- **New parties:** customers and suppliers with GSTIN, state, mobile, address and credit days.
- **Barcodes:** scan to give items their barcodes, then scan items straight into a bill. Each scan beeps.
- **Entries without internet:** make entries on the phone with no internet or the server off; they're sent by themselves when it's back, never twice.
- **Staff logins:** each person sees only what you allow, and their entries wait for your approval.

### Running it
- **Bahi Sync for Windows** sits in the tray on the Tally PC. It shows status, log and **Sync now**, starts with Windows, and keeps itself up to date. Syncing can be automatic, manual or paused.
- **Two servers at once:** for example Unraid and a cloud server.
- **Nightly backups** on the server, also copied to your **Google Drive or OneDrive** if you connect one. Restore any of them from the app.
- **Android app** with a full **offline copy** of your books, which updates itself from inside the app.
- Hindi text works in PDFs. Dark mode follows your phone.

## Safe for your Tally data

- **Syncing only reads.** The only things Bahi ever puts into Tally are entries you made in the app. They go in as **new vouchers**, **new stock items** or **new parties**, never as changes.
- **Checked twice:** the server and the Tally PC both check every request before it reaches Tally, and anything else is blocked.
- **Exact figures:** balances, GST and stock are shown exactly as Tally has them. Bahi doesn't recalculate them.
- **Private:** your data stays on your own server, behind a password. You can put Cloudflare Access in front of it.

## How it works

<img src="docs/images/how-it-works.svg" alt="Tally PC sync agent sends data to the Bahi container on Unraid; the phone opens it through Cloudflare Tunnel" width="100%">

1. TallyPrime's built-in data server (port 9000) lets programs on the same PC read your books.
2. **Bahi Sync** checks Tally every 2 minutes and sends only what changed: changed vouchers, masters and outstanding bills. It also adds the entries made in the app.
3. The **Bahi server** is one Docker container, written in Python with nothing else to install. It stores the data and serves the app.
4. Your **phone** uses the Android app or the web app, which you can install from Chrome.

## Updating

- **Server:** Unraid shows *update ready* on the container. Click it. Your data is kept.
- **Tally PC:** updates itself after the server updates.
- **Android app:** checks every time you open it and twice a day in the background, then asks you to update (a notification, and a bar at the top until you do).

See the **[changelog](CHANGELOG.md)** for what changed in each version.

## Repository layout

| Folder | What's inside |
|---|---|
| `server/` | The Docker app, using the Python standard library plus Pillow for Hindi text in PDFs. |
| `agent/` | The sync on the Tally PC (PowerShell). It updates itself from the server. |
| `windows/` | Bahi Sync for Windows and its installer. |
| `android/` | The Android app. |
| `unraid/` | The Unraid template. It is also listed in Community Apps. |
| `tests/mock_tally.py` | A pretend Tally server for testing without real books. |
| `docs/` | Guides and screenshots. |

GitHub builds every change automatically:
- the Docker image `ghcr.io/bdlnaredi/bahi:latest`;
- `BahiSync-Setup.exe`;
- `Bahi.apk`.

## Help

Open an [issue on GitHub](https://github.com/bdlnaredi/bahi/issues). For sync problems, attach the report from Bahi Sync → **Tools** → **Diagnose**. Look through it first and remove anything you don't want to share.

## License

Copyright (C) 2026 bdlnaredi

Bahi is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License version 3](LICENSE) or any later version. If you share a changed
version, you must share its source code under the same license. Bahi comes with no warranty.

Bahi is not affiliated with or endorsed by Tally Solutions. TallyPrime is a trademark of its owner.
