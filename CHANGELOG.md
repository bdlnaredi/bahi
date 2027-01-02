# Changelog

Everything that changed in Bahi, newest first. The version is the server version shown in the app under Settings. "Tally PC" is the sync on the PC that runs TallyPrime (Bahi Sync), which updates itself from the server.

## 5.0.27 (2 January 2027)

- **Tax Invoice or Bill of Supply, by itself.** A sales bill that charges GST now prints as **Tax Invoice**, and one that charges no GST at all (exempt or nil-rated goods, or a composition dealer) prints as **Bill of Supply**, on A4 and thermal PDFs, including the ones you share and email. It's on by itself; switch it off in Settings → PDF settings → PDF header. Your own Sales title is kept for GST bills, and the Bill of Supply title can be renamed there too.
## 5.0.26 (2 January 2027)

- **Choose the bank details on invoices.** Settings → Logo and signature has a new **Bank details on invoices** setting for each company: **Automatic** (as before: the bank ledger with the biggest balance that has an account number), **Pick a bank** (choose which bank ledger prints, if you have several accounts), **Type it in** (account holder, bank name, account number, IFSC and branch typed into Bahi) or **Don't print**. It shows exactly what will print. Applies to invoice and quotation PDFs, including the ones you share and email.
- The bank box now also prints the account holder's name and the bank's own name when they're known.
- **Fixed:** some Tally versions keep a bank ledger's account number and IFSC a level deeper than Bahi looked, so invoices shared from Bahi had no bank details even though Tally printed them. Bahi now finds them there too, and every company sends its ledger details once more after this update so they show up without any changes in Tally.
## 5.0.25 (31 December 2026)

- **Email statements and pending bills from each company's own address.** On a ledger, **More → Email statement** emails the party its statement for the dates on screen, and **More → Email pending bills** its unpaid bills, each with the PDF, their balance (or the total pending and overdue) and their customer link. On a computer, each row on Receivables and Payables has an envelope button for the pending bills. With no address on file Bahi asks once and keeps it.
- **Monthly statements, by themselves.** Settings → Email receipts and invoices has a new **Email monthly statements** switch. On or after the day you choose (the 3rd by default), every customer with an email address who had entries last month or still has a balance gets last month's statement, once a month, from that company's own address. **Send last month's now** sends them at once. With many customers they go 150 per sync, to stay inside Gmail's daily limit.
## 5.0.24 (30 December 2026)

- **Each company can email from its own Gmail.** Settings → Email receipts and invoices now has a **Sent from** list: the **Main account**, and each company. Tap a company and give it its own address and app password, and its receipts and invoices go out from that address, with that business's name. A company without its own account uses the main account, as before, so nothing changes until you set one up. **Send test** tests the account you have open; **Use the main account instead** goes back.
- If one company's password stops working, only that company's emails stop; the other companies keep sending. **Recent emails** now shows which address each email went from, and the **Email** button on a receipt or invoice says which address it will go from.
- Backups now include the email settings, so the accounts don't have to be set up again after a restore.
## 5.0.23 (26 December 2026)

**A calmer look that works the same on every screen size.**

- **New look everywhere.** White cards on a light grey background, one green for buttons and links, red only for what you owe or what's overdue, amber only for warnings. The balance cards on a ledger and on Receivables are white now, with the amount itself in green or red, instead of big coloured slabs. Row buttons (WhatsApp, PDF, ledger) are quiet grey icons. One style for chips and one for tabs.
- **Type that comes with the app.** Bahi now carries its own font (Inter) instead of loading one from Google, so it looks the same on every phone and computer, with or without internet. Numbers line up in columns.
- **Warnings rebuilt.** The big yellow "Data as of" box at the top is gone. Under the company name is one small line, "Synced today, 4:19 pm", with a green dot, or amber when Tally hasn't synced for a while or the Tally computer can't be reached. Tap the company name for the details, **Get fresh figures**, **Sync check** and switching company.
- **Home: one "Needs attention" list.** The red "Sync pending" bar and the stack of coloured reminder banners (customers to remind, licenses and renewals, supplier schemes, festival greetings, "Bahi has been updated") are now rows in one card. It hides itself when there's nothing. Above it, a card with To receive, To pay, sales this month, cash and bank. The computer dashboard's own list is now called **Worth a look**.
- **Amounts written one way.** Always ₹ with Indian commas. Whole rupees in lists, cards and totals; paise in voucher details, ledger statements and accounting reports; lakh and crore (₹56.85 L) only on small summary tiles. Zero is ₹0, and Dr/Cr is the same small word after the amount everywhere. Before, the same balance could show as "12,08,782", "₹12,08,782", "₹12.09 L" or "₹12,08,781.62".
- **New bottom bar on phones and tablets:** Home, Ledgers, a round green **New** in the middle (it replaces the floating Create Entries button that used to cover lists), Collect and **More**, which slides in the full menu with Vouchers, Items, Reports and everything else. If you can't make entries, the middle button opens Items.
- **Tablets and big screens.** The computer layout (dark menu on the left) now starts at 900 pixels, so a tablet turned sideways gets it too; on wide screens the content is centred instead of hugging the left edge. Tablets held upright get a wider single column with the phone's bottom bar.
- **Fixed:** on small phones (320 and 360 pixels wide) the ledger's Statement / Pending bills / Interest / Timeline tabs ran off the screen; they now scroll sideways. The ledger's debit and credit no longer break in the middle of a number. A blank white bar on the ledger's balance card is gone. "1 days ago" now says "1 day ago".
## 5.0.22 (25 December 2026)

- **Barcode and price labels** (Items → Barcode labels): pick items and how many labels each, and print the item name, MRP (struck through when you sell for less), your price, "You save ₹…", the barcode and its number, and optionally the unit and a packed-on date. Label printer rolls (50 × 25, 38 × 25, 50 × 30 mm, or two across) or A4 sheets of 65, 24 or 14 labels, starting after the labels already used. MRPs you type are remembered; prices start at the last selling rate in Tally. Items without a barcode can be given one (a 12-digit shop code starting with 2) that scanning in Bahi then finds.
- **Supplier schemes** (Purchase → Supplier schemes): add a supplier's target (quantity or purchase value, one or more levels, reward per unit, as a % or a fixed amount) and Bahi counts the purchases in Tally, returns taken off: bought so far, reward earned, what's left for the next level and how much a day, where you'd end up at this pace, and every purchase counted. Mark the reward claimed and received. Home reminds you when a scheme ends within 15 days short of its next level.
- **Licenses and renewals** (Settings → Licenses and renewals): GST, FSSAI, shop and trade licenses, weights and measures stamping, fire NOC, digital signature, vehicle insurance, fitness and PUC and more, each with its expiry date, a reminder before it, the renewal fee, and photos or PDFs of the document. **Renewed** moves it to the next expiry and keeps the history. Reminders on Home, and on Telegram when it's set up.
- **Backups now hold more:** CRM (follow-ups, enquiries, WhatsApp inbox), festival greetings, customers' email addresses, party interest settings, logo, signature and PDF settings, the business web page, and the new schemes, renewals (with documents) and label MRPs. Restoring a backup no longer fails with "activity.log inside that backup is damaged".
- Barcodes made only of digits print narrower, so an odd-length code such as a 13-digit maker's barcode fits small labels.

## 5.0.21 (13 December 2026)

- **Voucher number on receipts, payments, contra and journal entries made in the app:** the form shows the number the voucher will get in Tally (the latest one plus one), which you can change, and it goes into Tally with that number. Numbers already used in Tally this year, or held by entries still waiting for the sync, are skipped, and a number Tally already has is refused. Sales invoices get the same care, so two invoices waiting for the sync no longer get the same number. The number also shows in Entries from phone.

## 5.0.20 (12 December 2026)

- **Use your own Google app:** the steps now say to name the app after your business (as on your home page) and that Google's verification isn't needed for your own use.

## 5.0.19 (12 December 2026)

- **New Bahi logo:** "BAHI" in bold green with a green line under it. It's the app icon on the phone (home-screen app and Android app), in the browser tab, on the Bahi Sync installer and tray on the Tally PC, at the top of the computer menu and on the login screen. The logo files (PNG, JPG and SVG) are in `docs/brand`.

## 5.0.18 (12 December 2026)

- **Check internet** in Settings → Backups: tests whether the server can reach Google, OneDrive, WhatsApp, Telegram and GitHub, each address over IPv4 and IPv6, and says plainly what's wrong (no internet, DNS, or only Google blocked by a firewall, VPN or ad-blocker). It runs by itself when the Google sign-in can't reach Google.

## 5.0.17 (12 December 2026)

- **Use your own Google app:** the steps now say to leave "Authorized JavaScript origins" empty and paste the address under "Authorized redirect URIs" (Google says "Invalid Origin" when it goes in the first box).

## 5.0.16 (12 December 2026)

- **Terms of service page** at `/terms`, next to the home page, privacy policy and data deletion pages (Google asks for all three when you publish your own Google app).
- **Privacy policy** now says that a backup copy is kept in the owner's Google Drive or OneDrive, and how Bahi uses Google Drive access (only the owner's own backups, under Google's Limited Use rules).
- **Use your own Google app** steps now include the Branding links to fill in.

## 5.0.15 (12 December 2026)

- **Google Drive backups with your own Google app:** when Google refuses rclone's shared app ("This app has reached its sign-in rate limit"), set up your own free Google app once (Settings → Backups → Use your own Google app, with step-by-step help) and sign in to Google Drive from Bahi's Settings in any browser, without the Tally PC. Backups stay in the same Drive folder.

## 5.0.14 (12 December 2026)

- **Backups to Google Drive / OneDrive:** a copy that fails because the server had no internet at that moment is now tried again every 30 minutes for 6 hours instead of waiting for the next night. The error says plainly whether the server was offline or the sign-in has expired (rclone's own message blamed the token in both cases). **Copy now** also copies Tally's backups.

## 5.0.13 (12 December 2026)

- **Settings → PDF settings**, like Livekeeping's PDF configuration, per company:
  - **Thermal invoices:** 3 inch (80 mm) or 2 inch (58 mm) receipt-printer bills for sales invoices, credit notes, quotations, sales orders and delivery notes (e-invoices stay on A4). **Other format** on a voucher opens it as A4, 3 inch or 2 inch for one print.
  - **Ledger PDF switches:** opening and closing balance, running balance column, narration, voucher type and number, items, bill-wise details, company contact and email.
  - **Outstanding PDF:** a new pending-bills PDF from Receivables and Payables (all parties, or one party's bills), with a choice of columns and of how overdue days are counted.
  - **PDF header:** your own title for each kind of voucher.

## 5.0.12 (12 December 2026)

- **On a computer, Bahi now looks like Livekeeping's web app:** a dark menu on the left with groups that open (Sales, Purchase, Cash & Bank, Items, GST, Reports, My Entries ...), Create Vouchers at the top, and a white top bar with the company, when it last synced, a search box and your account. The phone layout is unchanged.
- **Dashboard cards on a computer:** Summary (cash, bank, stock, receivables, payables), Need attention (inactive customers and stock, customers who owe with no mobile or email), Sales & Receipt for 12 months, Receivables by age of bill with what falls due in 15 and 60 days, Top 10 customers, suppliers and items, Day Book for today and yesterday, and GST and TDS due dates.
- **New screens for each voucher type** (Sales, Credit Note, Receipt, Purchase, Debit Note, Payment, orders and notes): by Month, by Bill or by Ledger, with Excel and Add New.
- **Receivables and Payables table** with credit days and average pay days, filtered by overdue, due today, not due or mobile missing.
- **Parties table**: customers and suppliers with last sale or purchase date, credit limit and days, and closing balance.

## 5.0.11 (12 December 2026)

- **Business web page:** a switch to show or hide your WhatsApp number (and the WhatsApp us button) on the website, and a box to type the number if it isn't the one connected to Bahi.

## 5.0.10 (10 December 2026)

- **e-Way Bill page:** now has the QR code at the top right, as on the official print (e-way bill number, the generator's GSTIN and the generation date and time), and the e-way bill number as a barcode at the bottom.

## 5.0.9 (10 December 2026)

- **Choose whether invoices print the consignee** (Settings → Logo and signature → Consignee (Ship to) on invoices):
  - **Always:** as Tally prints it.
  - **Only when different from the buyer:** just the buyer, unless the goods go to another party or address.
  - **Never:** only the buyer.

  The e-Way Bill page still shows where the goods go.

## 5.0.8 (10 December 2026)

- **e-Invoice PDFs fit on one page again.** The e-invoice header (IRN, Ack No., Ack Date and the signed QR code) is now compact, so the footer no longer spills onto a second page. That footer is the declaration, bank details, UPI code and signature. An invoice with an e-way bill still gets its e-Way Bill page, as before.
- The signature on an invoice no longer covers the "Scan to pay with UPI" text.

## 5.0.7 (10 December 2026)

- **Disconnect WhatsApp** (Settings → WhatsApp statement bot):
  - **What it does:** the bot stops, Meta is told to stop sending your messages to Bahi, and Bahi forgets the number and its access token. Messages that still arrive are ignored.
  - **Meta app details:** you choose whether to keep them (to connect again with one tap) or forget them too.
  - **What stays:** chats already in the inbox, and the WhatsApp Business app on your phone.

## 5.0.6 (9 December 2026)

- **Customer links in Hindi:** customers tap **हिन्दी** at the top of their page.
  - **On the page:** labels and dates are in Hindi, debit and credit show as नामे and जमा, and voucher types are translated, such as बिक्री and प्राप्ति. Names stay as in Tally.
  - **Statement PDF:** it comes in Hindi too.
  - **Remembered:** the page keeps the choice on the customer's phone, and `?lang=hi` on a link opens it in Hindi.

## 5.0.5 (9 December 2026)

- **Receipts and invoices by email** (Settings → Email receipts and invoices):
  - **Automatic emails:** when a payment or a sales invoice reaches Bahi, the party gets an email with its PDF, the amount and their balance.
  - **Sending account:** Gmail (with an app password), Outlook, Zoho, Yahoo or any SMTP service, with a test send.
  - **Separate switches** for receipts and invoices. Only vouchers from the day you switch one on are sent, and each goes once.
  - **Email button** on receipts and sales invoices, to send one by hand.
  - **Recent emails** shows what went out and why anything failed.
- **Customer links ask for an email:** customers can add, change or stop the address their receipts and bills go to. Without one, the email in their Tally ledger is used.

## 5.0.4 (9 December 2026)

- **Ledgers open on the full statement:** a ledger now opens on the whole financial year, not on the month of its last entry. That month often held just one voucher, so the ledger looked like a single voucher. A party with nothing this year opens on all dates. *Month of last entry* and the other periods are still in the period list.

## 5.0.3 (9 December 2026)

- **Greeting card on your own photo** (CRM → Greetings → **Your photo**): pick a photo and Bahi puts your logo and the festival message on it.
  - **Place them:** drag the logo and the message on the card, or use the buttons (logo in any corner, top or bottom; message at the top, middle or bottom).
  - **Change them:** the logo size and white background, the words, text size and colour, a dark band behind the words, and your business name.
  - **Sizes:** square, post (4:5) or WhatsApp Status (9:16).
  - **Sharing:** share or download it like the Bahi design. The photo stays on the phone.

## 5.0.2 (9 December 2026)

- **Holidays on the business page** (Settings → Business web page → Holidays):
  - Weekly offs, offs every other week, monthly offs (like 2nd and 4th Saturday, or the 1st of every month), and one-off dates.
  - **Amavasya** and **Purnima**: Bahi works out each new and full moon date itself.
  - The page shows **Open today** or **Closed today**, the days you're closed, and the coming holidays.

## 5.0.1 (30 November 2026)

- **Home page at the main address:** someone who isn't logged in now sees your business home page instead of the sign-in. A **Login** button at the top opens the sign-in (`/login`). After logging in you're back at the main address in the app, and logging out brings you back to the home page. The Android app still opens its sign-in directly. The offline copy of the app is never replaced by the home page.
- **Customer links in bulk** (Settings → Customer links):
  - **Stop many at once:** filter by all, never opened or not opened for 3+ months, search, then tick **Select all** or the ones you want and tap **Stop selected**. Stopped links are deleted.
  - **On/off switch:** while it's off, no links are made or sent, and links already given out don't open. Switch it back on and they work again.
- **Connect WhatsApp Business app:** linking failed with Meta's "Error validating verification code… redirect_uri" message. Bahi now tells Meta which page the sign-up ran on. If Meta still refuses, the message says which address to add in the Meta app.
- **Business web page** (Settings → Business web page): three public pages that open without a login.
  - `/about`: a home page for your business, with your logo, name, what you deal in, address and map, phone, WhatsApp, email, hours and GSTIN.
  - `/privacy`: a privacy policy.
  - `/data-deletion`: how a customer gets their data deleted.

  Meta asks for all three before it approves the WhatsApp app.
- **Delete my data on WhatsApp:** a customer who sends "DELETE MY DATA" (or "मेरा डेटा हटाओ") has their WhatsApp messages, request history and enquiries deleted from Bahi, and gets a confirmation. Bills and payments in Tally aren't touched.
- **Festival greetings** (CRM → Greetings):
  - **Calendar:** Diwali, Holi, Raksha Bandhan, Eid, Christmas, New Year and other festivals through 2027. The owner can move a date, switch a festival off, or add occasions of their own (a shop anniversary, say).
  - **Greeting card:** a card for each festival with your logo and business name, to share on your WhatsApp Status or a broadcast list. The Android app shares it straight to WhatsApp.
  - **Messages:** a ready message in Hindi, English or both, which the owner can change for each festival. Tap **Send** next to each customer and WhatsApp opens with their own message from your own number, at no cost. Sends are marked, so staff can carry on from another phone.
  - **Home reminder:** Home reminds you three days before each festival.
- **Month-end statements:** the green Send buttons showed no text.
- **CRM** (Reports → CRM; side menu on a computer). Kept in Bahi only, nothing goes to Tally:
  - **Follow-ups:** things to do for a customer or an enquiry, with a date and who it's for (you or staff). Overdue, today and coming up; tick when done, or move to tomorrow or next week. Home shows what's overdue or due today.
  - **Enquiries:** leads not yet in Tally, with stages (new, contacted, quoted, won, lost), likely value, source, notes and follow-ups. A won enquiry becomes a party through the new party form, filled in for you.
  - **Timeline** tab on every party's ledger: bills and payments from Tally, notes on calls and visits, follow-ups, WhatsApp messages and reminders sent.
  - **WhatsApp inbox:** every message to the linked business number, with the party's name from Tally, photos, files and voice notes, and messages sent from the phone. Reply from Bahi within WhatsApp's 24-hour window.
- **Staff permissions:** new **CRM** and **WhatsApp inbox** permissions.
- **WhatsApp bot on your WhatsApp Business app's own number:**
  - **Linking:** Settings → WhatsApp statement bot → Connect WhatsApp Business app links the number already on your phone's WhatsApp Business app through Meta's official sign-up (Embedded Signup, "coexistence") with your own Meta app, so there's no provider and no monthly fee.
  - **Day to day:** customers keep messaging the number they know, you keep using the app, and Bahi answers statement requests on the same number.
  - **When you're chatting:** Bahi sees what you send from the phone and stays quiet in that chat for 30 minutes.
  - **Separate number:** setting up the bot with its own number still works.
- **WhatsApp statement bot:** a customer or supplier sends "statement" (or hisab, khata, balance… in English or Hindi; your choice of words) to your business WhatsApp number, and Bahi replies by itself with their statement PDF for the year, balance, pending and overdue bills and their customer link. They're found by the mobile number on their ledger in Tally.
  - It works through Meta's WhatsApp Cloud API with your own Meta app: no provider, no monthly fee.
  - It only replies to messages the customer sends first, which Meta doesn't charge for, and never starts a chat.
  - Settings → WhatsApp statement bot walks through the one-time setup and shows recent requests.
  - Safety: only messages signed by Meta are accepted, a repeated message is answered once, and there's an hourly limit per number.
- **Logo and signature:** Settings → Logo and signature (owner only, per company). The logo prints at the top left of invoices, quotations, vouchers, ledger statements and price lists; the signature above "Authorised Signatory" on invoices, quotations and vouchers. A photo of a signature on white paper prints as ink only (the paper becomes see-through), and empty edges are trimmed.
- **Interest as Tally works it out:** each party ledger has an **Interest** tab with an on/off switch and Tally's parameters:
  - Transaction by transaction (bill by bill, part payments reducing the bill from their date) or on the running balance.
  - Rate per 365-day year, calendar year, 30-day month or calendar month, on debit, credit or all balances.
  - Applicability always or past due date (with grace days); calculate from the date of applicability, the due date or the date of the transaction.
  - Include the transaction date for amounts added and deducted, and rounding.
- The tab lists each bill with its days and interest for the period; the ledger PDF, Collect and WhatsApp reminders use the same figures. Parties without settings of their own follow Settings → Interest (customers only).
- **Changed in Tally:** Bahi now notices when a voucher it already has is edited, cancelled or deleted in Tally, and lists it under Reports → Changed in Tally with exactly what changed (old value crossed out, new one next to it); a deleted voucher shows what it held. Saving a voucher again with nothing changed (adding an e-invoice, say) doesn't count. Home shows a red notice until you've looked, and Telegram sends an alert after the sync that found them (Settings → Telegram: on or off, and from how many days old, so correcting today's bills doesn't alert). Owner only.
- **Entries without internet:** on the phone, entries can be made with no internet or with the server off. They wait on the phone (a bar at the top shows how many) and are sent by themselves as soon as the server can be reached, or with Send now. An entry is never taken twice, even if the connection drops while sending. The offline copy now also saves the entry forms.
- **Security:**
  - Wrong passwords: after 10 wrong tries from one address in 15 minutes, logins from there wait 15 minutes, and wrong tries are answered one at a time, so passwords can't be guessed quickly.
  - A change can't be sent to Bahi from another website open in your browser.
  - Bahi's pages can't be shown inside another site's frame (to trick you into tapping).
  - Packed (compressed) uploads are only accepted from your Tally PC and can't unpack to more than 1 GB, so nobody can crash the server with one small file.
  - Connections that stay silent for 5 minutes are closed, and the server no longer tells visitors which Python version it runs.
- **Vouchers → All:** the year and month chips now show how many vouchers there are, not a rupee total. That total added sales, purchases, receipts, payments and journals together, so it looked like sales but wasn't. Pick a tab (Sales, Receipt…) to see that kind's value for the year and each month; the Ledgers view does the same.
- **On a computer:** the new look now fits the wide screen. The Create Entries button sits at the bottom right instead of over the page, Home's tiles and notices use the full width, Analysis shows its parts in two columns, lists no longer stretch across the whole screen, and the menu on the left lists the new reports (Analysis, Day Book, Trial Balance, Sales overview, e-Invoice and e-Way).
- **Is an e-way bill or e-invoice needed?** Bahi now checks every sales invoice by the GST rules, since Tally doesn't:
  - Exempt, nil-rated and non-GST goods are left out of the e-way bill value, so a bill with only such goods needs no e-way bill or e-invoice, however big. A mixed bill is judged on its taxable goods only. Bahi goes by the tax actually charged.
  - The e-way bill limit is ₹50,000 between states and the state's own limit within it (Rajasthan ₹1,00,000), which you can change. Services, and invoices made against a delivery note, need none.
  - E-invoices only for tax invoices and notes to registered buyers and exports, and only if your business issues them (automatic, or set yes/no).
- Each sales voucher shows the check with its reason; **e-Invoice and e-Way Bills** lists what's needed and the big bills that need neither; and the sales invoice form says so under the total as you type.
- **Create Transaction:** the Create Entries button opens one list in Livekeeping's order, with new kinds of entry:
  - **Credit Note** and **Debit Note** (goods returned by a customer, or to a supplier), optionally against one of the party's pending bills.
  - **Delivery Note** and **Receipt Note** (goods sent or received before the bill).
  - **Purchase Order**, at each item's last buying rate.
  - **Stock Journal**: items going out and coming in, each with its godown (also for moving stock between godowns).
  - **Party**: a new customer or supplier with GSTIN (the state fills in from it), mobile, address and credit days.
  - **Physical Stock** opens Stock count; **Quotation** opens a new quotation.
- **Safety:** besides new vouchers and stock items, the Tally PC now also lets Bahi create new customer and supplier ledgers. It still never changes or deletes anything, and refuses a new ledger with an opening balance. Two new staff permissions: *Enter stock journals* and *Add customers and suppliers*.
- **Reports** are grouped down the left (Favourites, Accounting, My Entries, Financial, Top Reports, Sales Overview, Stock, GST, More). Tap ☆ to keep a report under Favourites.
- **New reports:** Trial Balance, Expenses (by month and ledger), items sold or purchased by value or quantity, Sales Overview (by month, bill, ledger, stock item, voucher type, ledger group or stock group), and In stock, Not in stock, Negative and Low stock lists.
- **Analysis:** the whole business on one screen: sales, receivables and payables by age, profit, expenses, Balance Sheet, top customers, stock and the vouchers made in the app.
- **A new, cleaner look** in the style of Livekeeping: white pages, green highlights, the Poppins font, and a **Create Entries** button on the main screens. The bottom bar is now **Home, Vouchers, Collect, Ledgers, Items, Reports**.
- **Home:** a row of tiles at the top (eWay, eInvoice with a count of bills still waiting, My vouchers, GST, Cheques, Bank reco), then a **Summary** of Sales, Receivables, Purchase, Payable and Receipt for the period you pick (**View more** adds Payment, Expenses, Cash, Bank and Stock), shortcuts to new entries and reports, and bills still waiting for an e-invoice or e-way bill. A red bar warns when the Tally PC hasn't synced for a day.
- **Vouchers:** tabs for each voucher type, a row of months with each month's total, and filters for **My vouchers**, **From Tally**, **Pending eInvoice** and **eWay**. Every voucher has WhatsApp and PDF buttons. **Ledgers** shows the same vouchers party by party.
- **Collect** (was Dues): Receivables and Payables by party or by bill, filtered by age (0-30, 30-60, over 60 days, with totals) and sorted by amount, oldest or name. Each party has **Remind**, WhatsApp, statement PDF and ledger buttons; **Bulk reminders** at the bottom.
- **Ledgers:** chips for All, Recent active, **Favourites** (tap ☆, kept on each phone), Sundry Debtors, Sundry Creditors, Banks and Cash, with the group's total at the top; sort by name or balance; WhatsApp and PDF on every row.
- **Items** (was Stock): **List** shows each item's HSN, average buying price, value sold and quantity in hand, with chips for In stock, Low, No stock and Negative. Tap the **bell** to set a low-stock alert. **Summary** shows opening, purchases, sales and closing; **Groups** shows each stock group's value; **Godown** opens stock by godown.
- **My vouchers:** vouchers made in the app are now told apart from the ones made in Tally.
  - **Vouchers** has three tabs: **All**, **My vouchers** (made in the app) and **From Tally**, each with its count. The Excel download follows the tab.
  - Every app-made voucher is marked **App** wherever vouchers are listed. The voucher itself says who made it in the app.
  - In **Entries from phone**, an entry that's in Tally links straight to its voucher.
  - New entries carry their entry number in the narration ("entered on phone by …, Bahi #12"), so each one is matched to its voucher exactly.
- **Search everything:** a magnifier at the top of every screen finds parties, items, vouchers (by number, party, amount or narration) and screens as you type, grouped, one tap to open.
- **Recently opened:** the last parties and items you opened are on the home screen, one tap away, and on the search screen before you type.
- **Home opens instantly:** it shows the figures from your last visit at once and swaps in the fresh ones when they arrive, keeping your place if you've scrolled.
- **Bahi Sync on Windows: Settings and Companies show everything, down to the last line.** Their pages now lay out each line themselves and scroll to the very end. The message line and buttons at the bottom take the height they need, at any window size or Windows scaling. Before, the last line could stay hidden under the bottom edge.
- **GSTR-1 and GSTR-3B follow the return period set in Tally.** A voucher moved to another month's return in Tally counts in that month, not the month of its date. A voucher excluded from the returns counts nowhere. Before, a purchase moved to next month still counted in this month's ITC. Each return has a "Moved between returns" card listing these vouchers. The Tally PC reads every voucher again once, on the next sync, to pick up the marks.
- **GSTR-3B tables 5 and 6.1:**
  - **5, exempt, nil rated and non-GST inward supplies:** (1) from composition dealers, and exempt and nil rated items; (2) non-GST. Each is split inter-state and intra-state, from the purchase bills.
  - **6.1, interest, late fee, penalty and other charges:** paid on the GST ledgers, by tax head.
  - Interest and late fee ledgers are no longer counted as tax anywhere in GSTR-1 or GSTR-3B. Each row compares with Tally's GSTR-3B export.
- **GSTR-3B, the rest of table 4:** 4(B) ITC reversed, (1) as per rules 38, 42 and 43 and section 17(5), (2) others, from the Stat Adjustment journals that reverse credit; 4(C) net ITC available, (A) less (B); 4(D)(1) ITC reclaimed that was reversed under 4(B)(2) earlier, and 4(D)(2) ineligible ITC under section 16(4) and restricted by place of supply rules. Each row lists its journals and compares with Tally's GSTR-3B export.
- **GSTR-3B table 4(A), ITC available**, in its five rows: import of goods, import of services, inward supplies liable to reverse charge, inward supplies from ISD, and all other ITC. Each row lists the vouchers behind it: purchase bills and returns, expenses with GST, and the Stat Adjustment journals that take the credit (by their Additional Details). A ✓ shows when 4(A)(3) agrees with the reverse charge tax in 3.1(d), and each row compares with Tally's GSTR-3B export when it's uploaded.
- **GSTR-3B, rebuilt from scratch** (Reports, GSTR-3B), table by table as in Tally. Tables 3.1 and 3.2 first; the ITC tables come next.
  - **3.1(a) to (e):** outward taxable, zero rated, nil rated and exempted, and non-GST supplies, taken from the GSTR-1 tables of the month. Reverse charge inward supplies (d) come from the Stat Adjustment journals in Tally that raise the tax liability.
  - **3.2:** inter-state supplies to unregistered persons, composition dealers and UIN holders, by place of supply.
  - **Checks:** a ✓ when 3.1's tax agrees with GSTR-1's sales tables. Upload Tally's GSTR-3B export (XML) to see ✓ or ✗ on each row against Tally.
- **GSTR-2B matching removed** (Reports): the screen, its upload and its files in new backups. Older backups that have GSTR-2B files still restore; those files are skipped.
- **GSTR-1 comparison: Tally's file is now accepted however it was saved.** The upload refused Tally's GSTR-1 export when Tally saved it as Unicode (UTF-16) or with extra details on its tags. It now reads those, and Tally's Excel export (.xlsx) too. Larger files (up to 40 MB) are taken, and a refused file now says why.
- **GSTR-1, rebuilt from scratch** (Reports, GSTR-1): every table, in the order and with the rows of Tally's GSTR-1:
  - **B2B (4A, 4B, 4C, 6B, 6C):** with taxable sales and reverse-charge supplies.
  - **B2C:** B2C (Large) (5A, 5B) and B2C (Small) by place of supply and rate (7).
  - **Exports (6A).**
  - **Credit and debit notes (9B):** registered and unregistered.
  - **Nil rated, exempt and non-GST (8A to 8D).**
  - **Advances:** tax on advances received (11A) and advances adjusted (11B).
  - **Summaries:** HSN summary (12, B2B and B2C) and the document summary (13: series, from–to, total, cancelled).
  - **Amendment tables:** shown, and empty, because amendments are made with fresh vouchers and notes in Tally.
- **How the figures are worked out:** tax is the amount on Tally's GST ledgers. The taxable value per rate is Tally's own assessable value on the GST lines where it is there, otherwise the stock lines at their GST rate.
  - **Registered buyers:** the buyer's GSTIN and Tally's registration type decide this.
  - **Inter-state:** IGST on the voucher or the place of supply decides this.
- **Check every figure:** each table opens to its invoices or rows.
- **Compare with Tally:** upload Tally's GSTR-1 export (Alt+E, XML), and every table shows ✓ or ✗ against Tally's vouchers, taxable value and tax.
- The Tally PC reads all vouchers again once, to pick up what GSTR-1 needs: the buyer's registration type, the Stat Adjustment nature for advances, each item's taxability, and the GST lines' assessable value.
- **Bahi Sync on Windows: windows fit the screen.**
  - Settings, Companies and the main window now size themselves to the Windows scaling in use (100%, 125%, 150% ...) and never open larger than the screen, for example a 1366 x 768 laptop.
  - Settings and Companies can be resized and maximised.
  - Text boxes and long hints follow the window's width.
  - Save, Cancel and Test connection stay at the bottom, always in view.
- **Removed, to be built again from scratch later:** the GST summary, GSTR-1 and GSTR-3B. This covers their screens, the server code, and the Tally PC's reading of Tally's GSTR-3B (Tally PC version 3.24).
- GSTR-2B matching and the e-invoice and e-way bill check stay.
- Backups made with 3.28 or 3.29 still restore. Their GSTR-3B files are skipped.
- **Tally's GSTR-3B for every month:** the Tally PC (version 3.23) now reads Tally's GSTR-3B for every month of the financial year, even when nothing changed in Tally.
  - Months it hasn't read yet are read first. After that each month is refreshed daily, and the latest two months every 15 minutes.
  - Before this, only the latest two months were read after a change, so older months showed Bahi's own working instead of Tally's.
- **Clear warning:** a month without Tally's figures now says so at the top, with a "Get Tally's figures" button. The Tally PC reads that month at its next sync.
- A detailed GSTR-3B you uploaded is never replaced by a less detailed copy from the Tally PC.
- **GSTR-3B reads Tally's own lines:** 3.1a to 3.1e and 4(A) lines 1 to 5, exactly as Tally labels them in its detailed export (for example "3.1a. Outward Taxable Supplies"). 3.1(a), 3.1(c), 3.1(d), 4(A)(3) and 4(A)(5), with their values and tax, now come straight from those lines, never from the 3.1 heading total. Nothing is worked out where Tally has the line.
- The "Tally's GSTR-3B" card shows Tally's detail lines.
- **GSTR-3B uses Tally's own figures.** The Tally PC (version 3.22) now reads Tally's GSTR-3B report for each month: this month and last month after every change, and every month of the year on a full sync. The 3B screen shows Tally's figures, marked "Figures from Tally's own GSTR-3B".
  - **When Tally's export has only section totals:** 3.1(a) is 3.1 less 3.1(d), and 4(A)(5) is 4(C) less 4(A)(3), with reverse charge from your reverse-charge journals.
  - **Shown as exported:** Tally's report rows appear as Tally gives them (3.1, 4(A), 4(B), 4(C), 5 and 6.1), with a note wherever Bahi's own working differs.
  - **Upload instead:** if your Tally doesn't answer the request, export GSTR-3B from Tally (Alt+E, XML) and upload it on the month's 3B screen.
  - Bahi's own working from the vouchers is used when Tally's report isn't there, or if you choose it.
- Backups include Tally's GSTR-3B figures.
- **GSTR-3B, journals and payments:** these are now sorted by the GST ledger's side, as Tally does, not only by debit or credit:
  - **OUTPUT ledger:** credited, it is tax payable. Debited (tax paid, set off, or moved to an electronic cash ledger), it is left out.
  - **INPUT ledger:** debited, it is credit taken. Credited in a set-off, it is left out; credited otherwise, it is credit reversed.
  - Before this, GST paid or set off through a journal could show up as input credit, and credit reversed could show up as tax on sales.
- **Check every figure:** each 3.1 and 4 box lists the vouchers that make it, with their amounts, plus a list of what was left out. 3.1(a) also says when its tax differs from GSTR-1's, and why.
- **Credit brought forward:** a switch chooses whether to use it in the set-off.
- **GSTR-3B, reverse charge in one journal:** Tally's single Stat Adjustment journal, "Increase in Tax Liability & Input Tax Credit", is now fully counted.
  - It covers both "Purchase Under Reverse Charge from Registered Dealer" and "Purchase from Unregistered Dealer".
  - When it debits and credits the same IGST ledger, that IGST used to net to zero and disappear. It's now counted in both 3.1(d) and 4(A)(3).
  - Ledger balances aren't affected.
- **Re-read once:** the Tally PC reads all vouchers again once more, to keep these lines.
- **Reverse charge entries now picked up** (GSTR-3B), the way TallyPrime records them:
  - **The purchase:** expense ledger with reverse charge, no GST on the invoice.
  - **The liability journal:** F7 Journal, Alt+J Stat Adjustment, Increase of Tax Liability, Purchase Under Reverse Charge, with GST ledgers credited. It goes in 3.1(d).
  - **The credit journal:** Increase of Input Tax Credit, with GST ledgers debited. It goes in 4(A)(3), even when it doesn't say reverse charge itself, because it uses the same "Tax Paid on RCM" ledger as the liability journal.
  - **Stat Payment:** the tax paid is counted as paid, not as a supply.
- **Why it was missed:** changed vouchers (and every voucher, on a Tally whose Day Book ignores dates) were read with a fixed list of fields that left out Tally's reverse-charge, Stat Adjustment and cheque details.
  - The Tally PC (version 3.21) now also asks Tally for everything it keeps on those vouchers, and the cheque details on bank lines.
  - Ledgers with RCM or Reverse Charge in their name are recognised too.
- If a month has reverse-charge purchases but no liability journal yet, GSTR-3B tells you which Tally entry to make.
- **Re-read once:** after updating, the Tally PC reads all vouchers again once, so entries already synced get their reverse-charge marks.

## 4.7.12 (17 November 2026)

- **Bill photo on entries:** when you or your staff make a payment, receipt or other entry on the phone, you can take a photo of the bill. The photo shows on the entry under Entries, so the owner sees it before approving.
  - Staff entries already wait for the owner's approval, unless the staff member is allowed to post directly.
  - The photo stays in Bahi and is included in backups. It isn't sent to Tally.
- **Hindi** (Settings, Language): menus, headings, buttons and labels in Hindi, chosen on each phone. Names of parties, items and ledgers stay exactly as they are in Tally. Some longer explanations are still in English.
- **TDS and TCS** (Reports): from Tally's TDS/TCS ledgers. It shows what you deducted or collected each month, what you paid to the government, the due date (7th of the next month, 30 April for March) and whether it was late. Totals are listed by section ledger and by party. TDS your customers deducted from you is listed apart, to check against Form 26AS.
- **Cheque register** (Reports): cheques received and issued.
  - From Tally: cheque number, date and bank on receipts and payments, shown as cleared once the bank date is set in Tally.
  - Written down in Bahi: post-dated cheques you're holding, which you can mark deposited, cleared or bounced.
  - Home shows the cheques due within a week.
- **Stock count** (Reports): count the shelves on your phone, by typing quantities or scanning barcodes, and compare with Tally's stock item by item.
  - Shows what's short or extra, with its value. Several people can count at once.
  - Share the differences on WhatsApp. Tally's stock isn't changed.
- **Fixed:** in 3.23 and 3.24, setting the sales target, marking a statement as sent and removing a GSTR-2B file didn't save. They do now.
- The Tally PC reads all vouchers again once, to pick up cheque details and post-dated marks.
- **GSTR-2B matching** (Reports): upload the GSTR-2B JSON (or zip) from the GST portal. Bahi matches each supplier bill with your purchase bills in Tally by GSTIN and bill number, and sorts them into:
  - **Matched:** same bill, same tax.
  - **Tax differs:** the bill is in both, but the tax doesn't agree.
  - **In 2B, not in Tally:** enter the bill in Tally, or check its number.
  - **In Tally, not in 2B:** the supplier hasn't filed it, so that credit is at risk.
- **E-invoice and e-way bills** (Reports): sales for the month that seem to need an e-invoice (sales to registered buyers, once your company issues e-invoices) or an e-way bill (goods over ₹50,000) but have none in Tally.
- **Year-end checklist** (Reports): vouchers that don't balance, stock below zero, cash below zero, suspense balances, bank accounts not reconciled, bills unpaid for over a year, advances, GST ledger balances, items without HSN or GST, and customers without a phone number. Each has the list and a link.
- **Staff activity** (Reports, owner only): who made which entry, reminder, quotation or change in the app, and when, with a filter by person. Logins are listed too.
- Backups now include GSTR-2B files, statement marks, sales targets and the activity log.
- **Cash flow forecast** (Reports): cash and bank over the next 30 days, as a chart and day by day.
  - It starts from your Tally balances, adds customers' bills on their due dates, and takes away suppliers' bills and your usual daily spending.
  - It shows the lowest point and its date. Overdue bills are listed apart, as they may or may not come in.
- **Customers who stopped buying** (Reports): regular buyers who haven't bought for more than twice their usual gap. Each has a WhatsApp "we miss you" message and a call button.
- **Month-end statements** (Reports): every customer who owes you, with a Send button that opens WhatsApp with their balance and a link to their statement.
  - Sends are marked for the month, so you or your staff can carry on from another phone.
  - Home reminds you in the first week of the month.
- **Sales target:** the owner sets a monthly target from Home. Home shows the progress bar, whether you're on track, and the sales needed each day to reach it.
- **Price list** (Reports): your items with rates (the last rate each was sold at in Tally), by stock group, with or without GST, as a PDF to share or print.
- **Payment notifications** (Android app, Settings, Android app): turn on to get "₹… received from …" on your phone when a receipt comes in from Tally. Tap it to open the receipt.
- **Say thank you:** a receipt voucher now has a WhatsApp thank-you button.

## 4.7.11 (17 November 2026)

- **GSTR-3B reworked:**
  - **Clear signs:** a minus figure used to show as plus. The screen now says *Cash to pay* and *Credit carried forward* instead of one "left to pay" figure.
  - **Reverse charge (URD purchases):** shown in its own place. Tax payable is in 3.1(d) and the matching credit in 4(A)(3); the rest of the credit is in 4(A)(5). Reverse-charge tax is paid in cash, never from credit.
  - Bahi reads reverse charge from Tally's own marks: the voucher's *reverse charge applicable* or *unregistered dealer (RCM)* flag, or a GST adjustment journal whose nature names reverse charge or an unregistered dealer. A tax line credited on a purchase is also counted as reverse charge.
  - **Set-off as on the GST portal:** IGST credit is used first, on IGST, then on CGST and SGST. Then CGST credit is used on CGST and then IGST, and SGST credit on SGST and then IGST. CGST and SGST credit never cross. Each head shows what each credit paid and the cash left to pay.
  - **Credit brought forward:** a debit balance on your GST ledgers in Tally at the start of the month counts as earlier credit and is used in the set-off.
  - **Your GST ledgers in Tally:** a new card shows each head's balance at the start and end of the month, as it is in Tally, marked Dr or Cr.
  - **One ledger for both sides:** tax is now sorted by the voucher it's on (sale, purchase, journal), not by the ledger's name. So a single CGST ledger used for both sales and purchases is counted correctly.
- **Re-read once:** the Tally PC reads all vouchers again once, to pick up the reverse-charge marks.
- **GSTR-3B on phones:** the table was wider than the screen, so the CGST and SGST columns were hidden off to the right and the figures looked out of place. Each part (3.1(a), 3.1(c), 4 and what's left to pay) is now its own card with IGST, CGST, SGST and the total each on its own line.
- **App lock** (Android app, Settings, Android app): Bahi asks for your fingerprint, face or phone PIN when it opens, and when you come back to it after more than a minute.
- **Home-screen widget** (Android app): today's sales and bills, cash and bank, and money to receive for the company you last opened, with the time of the data. It refreshes every 30 minutes and whenever you open Home; tap it to open Bahi. To add it, long-press the home screen, then Widgets, then Bahi.
- Backups now also include quotations, reminder marks and credit warning settings.
- The user guide has sections for all the new features.
- **Reorder list** (Reports, or Stock): items to buy now, grouped by the supplier you last bought each from.
  - An item is listed when it's at or below the reorder level set in Tally (or the minimum set in Bahi), or will run out within 15 days at its recent selling rate.
  - The suggested quantity covers about a month and keeps to Tally's minimum order.
  - *Send to supplier* opens WhatsApp with the list ready to send; *Copy list* copies it.
- **Item profit** (Reports): profit and margin on each item and each customer for any period. Selling value less the cost of what was sold, at the item's average purchase rate in Tally.
- **Quotations** (Reports): make a quotation for a Tally customer or anyone else, with items, GST and validity.
  - Share or print it as a PDF laid out like your Tally invoice, titled Quotation.
  - Mark it lost, or tap *Make sales order*: the order form opens filled in. Nothing goes into Tally until that order is saved.
- **GSTR-1 and GSTR-3B** (Reports): the month's returns in summary, put together from your Tally vouchers, to check before filing.
  - **GSTR-1:** B2B invoices (with each customer's GSTIN), B2C Large, B2C Small by rate, credit and debit notes, nil-rated sales, and the HSN summary.
  - **GSTR-3B:** outward taxable supplies and tax, input tax credit, and what's left to pay after the credit.
  - The tax is what's posted on Tally's GST ledgers, and each line's rate is the one Tally gave it. Bahi doesn't file anything: file from Tally's own GSTR reports or with your CA.
- **Compare periods** (Reports): this month, quarter or financial year against the one before and the same one a year ago.
  - Figures: sales, purchases, expenses, other income, money received and paid out, number of bills, average bill and customers billed, with the change in %.
  - Also the customers and items that moved the most.
- **Credit warning:** when you make a sales invoice or order, choosing a customer who is over the credit limit set on their ledger in Tally, or who has bills overdue more than 30 days, shows an orange warning with the oldest bills. It's only a warning: the entry can still be saved. Settings, Credit warning turns it off or changes the days.
- **Due dates:** Dues, *Due dates* shows bills by the day they fall due (bill date plus the credit period in Tally): a strip of the next 14 days with the amount on each, everything due in the next month, and what's already overdue. For both money to receive and money to pay.
- **Reminders:** Dues, *Reminders* lists every customer with overdue bills, newly overdue ones first. *Send reminder* opens WhatsApp with the overdue bills, their customer link and UPI payment, and marks them reminded for 7 days (staff see it too). Home shows "N customers to remind today".
- The Telegram morning summary now says what falls due today and how many customers to remind.
- Bahi now reads the credit limit and credit period on ledgers, and the reorder level and minimum order on stock items, from Tally.

## 4.7.10 (15 November 2026)

- **Bill references shown once.** TallyPrime sends a voucher's ledger lines twice (as *all ledger entries* and *ledger entries*), each with the same bill references, and Bahi kept both. Now it reads them from one list only. The Tally PC sends every voucher again once by itself so the stored copies are corrected (the first sync after updating takes a little longer). Pending bills worked out from vouchers are corrected by the same re-read.
- **Customer, item and ledger lists work in the Android app again.**
  - When making an invoice or any other entry, tapping Customer, Item, Charge or Ledger opens a list, and typing narrows it (any part of the name, e.g. "gup" finds Gupta Hardware). Tap a name to choose it.
  - Before, these used the browser's own suggestion list, which often shows nothing inside the Android app.

## 4.7.9 (15 November 2026)

- **Copies of TallyPrime's own backups.**
  - Set TallyPrime 7.0's Schedule Backup to save into a folder (Alt+Y, Backup & Restore, Schedule Backup), and pick the same folder in Bahi Sync, Settings, *Tally backup folder*.
  - Bahi Sync then copies each new backup file (like `TSDBK1800_100000.001`) to the Bahi server, exactly as Tally made it. When Google Drive or OneDrive is connected, it goes there too.
  - Download a file, or all of them as a .zip, from Settings, Backups, *Tally's own backups*, and restore it in Tally with Data, Restore.
  - Bahi Sync only reads that folder: it never writes, renames or deletes anything there, and never touches Tally's company data. A file Tally is still writing waits for the next round.
  - Files go up in 16 MB pieces, so big backups also work through Cloudflare. Files Tally has since removed are kept on the server 30 more days.
- Tally PC 3.20.
- **Log out from any screen:** a round button with your initial sits at the top right, next to refresh. It opens a menu with who is logged in (owner or staff), Settings, What's new, light or dark look, and **Log out**.
- **Tally PC 3.19:**
  - when the Bahi server doesn't answer (it's restarting after an update, or the network drops for a moment), the sync waits and tries again after 5 and then 19 seconds instead of failing straight away;
  - the log gives the real reason ("couldn't reach the Bahi server: Unable to connect ...", "server says: ...") instead of "Exception calling DownloadString".
- **"Data as of" date and time everywhere.**
  - The app shows *Data as of 15 Nov 2026, 12:02 pm* in a box under the company name on every screen, for you and your staff. A second line says whether Tally is connected or a sync is running.
  - When the figures are more than 3 hours old, the box turns orange and says how old they are.
  - Customer links show *Figures as on 15 Nov 2026, 12:02 pm* at the top, so customers know which moment their balance is from.
- The time is when Bahi last checked the company against Tally, not just the last time something changed, so a quiet afternoon with no new entries still shows the current time. Tally PC 3.18 reports this after every sync.

## 4.7.8 (14 November 2026)

- **Settings is a short menu now**, grouped like a phone's settings: *Tally and this phone*, *Customers and money*, *People and security* and *Your data*. Each row shows how it's set (Every 10 min, Off, 3 people, Last backup 6 hr ago) and opens on its own screen, instead of one very long page with everything open.
- **The app keeps working when the server is down.** If Unraid is off, the internet at the shop is down, or Cloudflare can't reach the server, the app opens straight away with the copy saved on the phone. An orange line says it's showing the saved copy. Before, it could show Cloudflare's error page or keep loading for minutes.
  - When the server is only slow, the saved copy shows after a few seconds, and fresh figures replace it as soon as the server answers.
  - New entries, PDFs and sharing still need the server.
- **What's new:** Reports, What's new lists the changes in every version, newest first. After an update, Home shows a "Bahi has been updated" card that opens it.
- **The Android app keeps itself up to date:**
  - it checks for a new version every time it is opened (at most every 15 minutes), not twice a day;
  - when one is ready, it asks you to update every time you open the app, and an orange **New Bahi app ready** bar with an **Update** button stays at the top until you do;
  - it also checks twice a day in the background and sends a notification ("Update the Bahi app"); tap it to update. Android 13 and later ask once to allow notifications.
- **Ledgers open on the month of their last entry** (choose *Month of last entry* again from the period list at any time), so a party you last billed in August opens on August instead of an empty month.
- **Print** on ledgers and vouchers. In the Android app it uses the phone's own printing (any printer the phone knows, or Save as PDF); on a computer the print window opens straight away. The Android app needs updating for this (Reports, Update app).
- The figures you will receive are on a **green** card now (what you owe stays red).
- The period picker has a calendar icon and the word *Showing* in front, so it reads as "Showing: This month".
- **A simpler, calmer look:**
  - a soft grey background with white cards, and bold colour only on the figures that matter;
  - Home has one **New entry** button that opens a sheet of entry types, instead of a row of nine buttons;
  - the period is one dropdown (This month, This year ...) instead of six buttons.
- **Ledgers:**
  - a bold balance card says in plain words what the balance means: "You will receive", "You owe", "Advance from them", or "Balance" and "Overdrawn" for banks;
  - **Statement** and **Pending bills** are now separate tabs instead of one long page;
  - Share, WhatsApp and Call stay on the screen; PDF, Excel, customer link and UPI request are under **More**.
- **Bank and cash accounts swap the colours:** money in (Dr) is green and money out or an overdraft (Cr) is red, in the ledger, lists, Home and vouchers. A party's ledger keeps Dr red and Cr green.
- On a phone, menus and sheets rise from the bottom of the screen.

## 4.7.7 (14 November 2026)

- While the Tally PC is syncing, the app says so at the top: **Syncing from Tally now** (with the company, when you have several), with a blinking blue dot and when it started. When the sync finishes, the app shows the new figures by itself.
- **Tally PC 3.17:** companies with many vouchers no longer get stuck on "Tally didn't send its list of vouchers". Tally now has up to 10 minutes to answer (it was 100 seconds). If the whole list still doesn't come, it is asked for one month at a time, and the log gives Tally's real reason.
- Bahi is listed in Unraid's **Community Apps**: search for *bahi* in the Apps tab.

## 4.7.6 (9 November 2026)

- **New stock items from the app:** Stock, **+ New item**, with name, stock group, unit, HSN, GST rate, alias and barcode. It goes into Tally at the next sync as a new item only; Tally refuses a name it already has, so existing items are never changed. Staff need the new *Add stock items* permission.
- **Scanning:** each barcode read beeps, and the scanner waits for **Scan next** or **Done**. An unknown barcode offers *Make a new stock item*.
- Tally PC 3.16: the safety check now allows exactly two kinds of writes into Tally: new vouchers and new stock items.

## 4.7.5 (9 November 2026)

- **Barcodes:** scan to give stock items barcodes, and scan items into sales and purchase entries.

## 4.7.4 (8 November 2026)

- **UPI payment requests:** set your UPI ID in Settings. Ledgers and dues get a *Request payment* button, invoices print a UPI QR code, and customer links show a **Pay with UPI** button.
- **Sync to two Bahi servers at once** (Bahi Sync, Settings, *Also sync to*), for example Unraid and a cloud server while you compare them. Phone entries from either one go into Tally only once.
- **Backups in Google Drive or OneDrive** on Unraid too: Bahi Sync, Tools, *Back up to Google Drive* (or OneDrive). Every night's backup is copied there, and the last 30 are kept.

## 4.7.2 (1 November 2026)

- **Customer links:** each party gets a private read-only page with their balance, pending bills, statement PDF and every invoice. The link is added whenever you share a ledger or voucher on WhatsApp or Telegram, and you can turn any link off.
- **Android app:** update the app from inside the app. Sharing and opening PDFs no longer fails with "java.lang.Throwable".
- **Ledgers and sales follow the period:** this year by month, this quarter by week, this or last month by day.

## 4.6.8 (1 November 2026)

- **Invoice PDFs:**
  - a purchase shows the supplier, not your own company, and on its e-way bill page *From* is the supplier and *To* is your company;
  - your company's GSTIN, address, bank branch and IFSC, and registrations such as UDYAM or FSSAI, read from where TallyPrime keeps them, on every PDF.
- **GST summary** shows the rate and tax Tally applied to each HSN and stock line, exactly as in Tally, including bills with several GST slabs.
- **Installer:** starting with Windows is an install option (on by default).

## 4.6.1 (31 October 2026)

- Stock lines no longer show twice on invoices.

## 4.6 (31 October 2026)

- **BahiSync-Setup.exe:** installs Bahi Sync in Program Files with a Start menu entry, starts with Windows, and moves an older copy's settings over by itself.
- **Several companies:** tick every company to sync under Companies in Bahi Sync (each with its own start date if you like), then switch between them in the app.
- **Invoice PDFs:** the full invoice number, never cut short, and a second page for the e-way bill.

## 4.3 (26 October 2026)

- **Telegram ledger lookups:** send the bot a party's name, spelt any way, and get their balance, statement and PDF.

## 4.2 (26 October 2026)

- **Safer syncing:** the server decides per month and per voucher what to resend, and a voucher Tally lists but never sends no longer holds up syncing.
- Tally PC 3.9: the month check works with Tally's real replies, and the Tally PC never goes back to an older version.

## 4.0 (26 October 2026)

- **Bahi Sync for Windows (BahiSync.exe):** a tray app on the Tally PC with status, log, **Sync now** and settings.

## 3.7.1 (26 October 2026)

- Tally PC 3.6 and 3.7: months are counted only on real vouchers, and files update only between syncs.

## 3.7 (26 October 2026)

- Tally PC 3.5: a stuck sync no longer blocks the next one.

## 3.6 (25 October 2026)

- **Safer syncing:** a month is never replaced with fewer vouchers than Tally lists. Goods notes count for stock only.

## 3.5 (25 October 2026)

- **Invoices:** other charges (labour, loading, packing, cartage). Type the taxable amount and the rate is worked out.

## 3.3 (24 October 2026)

- **Sales invoices and purchases from the phone**, with items and GST.
- Balances shown exactly as Tally has them. Voucher type on every entry, with a choice when you have several. Journal and contra entries from the phone.
- **Android app** with a full **offline copy**: every ledger, stock item, dues, reports and the last year's vouchers stay on the phone. Cloudflare Access login works inside the app.

## 3.1 (18 October 2026)

- Ledger balances are checked against Tally at every month-end and fetched again where they differ.

## 3.0 (17 October 2026)

- **The Tally PC updates itself** whenever the server is updated.
- **Bank reconciliation** from an Excel or CSV bank statement.
- **Stock by godown.**
- **Never deletes or changes anything in Tally:** every request is checked on the Tally PC before it reaches Tally.
- Restore backups from the app. Settings and Reports open before the first sync.
- The GSTR-2B check was removed.
- Interest on overdue bills, stock alerts on Telegram, e-invoice QR and e-way bill on invoices, Hindi in PDFs.
- Stock combined across godowns. Opening stock from Tally's month-end figures.
- **Balance Sheet and Profit & Loss** in Tally's own layout.
- Only the vouchers that changed are sent, not whole months.
- Sync automatic, manual (**Sync now**) or paused.
- A brighter look, with separate phone and computer layouts.
- Stock with opening, in, out and closing for any period. Ledgers open on this month.
- Voucher types combined under their Tally heading, or one at a time.
- **Staff logins** that see only what you allow.
- **Receipts, payments and sales orders from the phone**, with your approval for staff entries.
- Balance Sheet, cash and bank book, follow-up list with notes and promised dates, nightly backups.
- Cancelled vouchers handled, faster sync, sales analysis, Excel downloads, Telegram morning summary and payment alerts.
- **Sales by day**, ledgers sorted by name, balance or activity.
- *This year* means the current financial year.
- Change password and delete old data in Settings; a Sync check screen.
- Fixes for Tally add-on fields, emoji in Tally data, and Tallys whose Day Book ignores dates.
- Orders and memorandum vouchers kept out of balances and stock.
- First release:
  - ledgers, vouchers, bill-wise outstanding with ageing, stock, GST summary and Day Book on the phone;
  - Tally-style Tax Invoice, voucher and Ledger Account PDFs;
  - an Unraid template.
