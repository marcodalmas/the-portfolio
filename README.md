# The Portfolio

Il tuo portafoglio DEGIRO: posizioni, P/L con LIFO e commissioni, dividendi, minus da riportare e simulatore di vendita. Stessa password e stesso archivio cifrato di The Ledger. L'app non invia mai ordini: quelli li inserisci tu su DEGIRO.

## 1. Pubblicala su GitHub Pages (una volta sola)

1. Su github.com crea un repository pubblico chiamato **portfolio** (account marcodalmas).
2. "Add file → Upload files": trascina **tutto il contenuto** di questa cartella (index.html, style.css, sw.js, manifest.webmanifest, le cartelle js e icons). Conferma con "Commit changes".
3. Settings → Pages → Source: "Deploy from a branch", branch **main**, cartella **/ (root)** → Save.
4. Dopo un paio di minuti l'app è su **https://marcodalmas.github.io/portfolio/**.

Deve stare sullo stesso indirizzo di The Ledger (marcodalmas.github.io): è così che riconosce il suo archivio e la sua password.

Se cambi la password in The Ledger, apri The Portfolio: in Altro → Password dell'archivio (o direttamente alla schermata di sblocco, inserendo la nuova password) ti chiede anche quella di prima e ricifra l'archivio con la nuova. Gli altri dispositivi la chiederanno alla prima sincronizzazione.

## 2. Sincronizzazione tra iPhone e Mac

Nel progetto Supabase di The Ledger: SQL Editor → New query → incolla il contenuto di **supabase.sql** → Run. Crea la tabella `portfolio_records`, separata da quella di The Ledger. Sul server vanno solo dati cifrati.

Poi nell'app: Altro → Impostazioni → Sincronizzazione → Configura, con la stessa email e password del database che usi in The Ledger.

## 3. Le due chiavi gratuite per i dati di mercato

- **Finnhub** (prezzi): finnhub.io → "Get free API key".
- **Alpha Vantage** (dividendi annunciati, P/E, EPS, beta, obiettivo analisti): alphavantage.co → "Get your free API key".

Inseriscile in Altro → Impostazioni: si salvano cifrate nel tuo archivio e, con la sincronizzazione attiva, arrivano anche sugli altri dispositivi. I cambi BCE arrivano da Frankfurter e non richiedono chiavi.

## 4. Primo avvio

1. Apri l'app in Safari, sullo stesso dispositivo dove usi The Ledger, e scegli "Usa l'archivio di The Ledger" con la sua password.
2. Altro → Importa da DEGIRO: carica **Transactions.csv** ed **Estratto conto (Account.csv)** dalla sezione Attività di DEGIRO, dall'apertura del conto a oggi.
3. Altro → Fisco e minus: scrivi i risultati che hai dichiarato (2024 **+3,47**, 2025 **−133,22**). Le minus si riportano da quelli.
4. Su iPhone: Condividi → "Aggiungi alla schermata Home". Su Mac (Safari): File → "Aggiungi al Dock".

Gli aggiornamenti successivi sono semplici: scarichi di nuovo i due CSV (anche solo le ultime settimane) e li importi. I movimenti già presenti vengono saltati.

## Big Investors

Nella sezione Big Investors segui i portafogli dei grandi investitori dai loro depositi alla SEC.

**Installazione (una volta sola).** Su Supabase, nel progetto di The Ledger: Edge Functions → Deploy a new function → Via Editor → nome **big-investors** → incolla il contenuto di `supabase/functions/big-investors/index.ts` → Deploy. La funzione legge solo archivi pubblici (SEC EDGAR e OpenFIGI), non tocca le tabelle e risponde solo a chi ha fatto l'accesso.

**Documenti letti**

- **13F-HR** e rettifiche **13F-HR/A**: posizioni di fine trimestre, anche quelle rese pubbliche in ritardo.
- **Form 3, 4 e 5**: operazioni con data e prezzo effettivo, per chi supera il 10% di una società.
- **13D e 13G**: quote oltre il 5%.
- **N-PORT**: portafoglio completo di un fondo americano, compresi i titoli fuori dagli USA.
- **10-K, 10-Q, 8-K, N-CSR**: elencati con il collegamento all'originale.

**Prezzo medio d'acquisto.** È sempre la media ponderata per le azioni: (medio × azioni possedute + prezzo × azioni comprate) ÷ azioni totali. Il 13F non dice a quanto si è comprato, quindi per ogni acquisto si usa, nell'ordine: il prezzo dei Form 4; la media del trimestre pesata per i volumi; la media tra inizio e fine trimestre; per i titoli nuovi, il prezzo di fine trimestre. Il metodo è scritto accanto a ogni acquisto. Si possono modificare a mano il prezzo di ogni acquisto e il medio complessivo.

**Nuovi 13F**: su conferma (predefinito) o in automatico, da scegliere per ogni investitore in Opzioni. Il controllo avviene all'apertura dell'app.

## Collegamento con The Ledger

The Portfolio pubblica nel proprio archivio cifrato i dati che servono al bilancio di The Ledger: dividendi e ritenute, vendite con plus/minusvalenza, imposte maturate, costi del broker, versamenti e, una volta al giorno, il valore dei titoli ai prezzi di chiusura dell'ultimo giorno di borsa concluso. The Ledger li legge (dallo stesso dispositivo o dal database) e li mette nel conto economico e nella riserva di valutazione.

## Come calcola

- **LIFO** per titolo (regime dichiarativo). Costo = controvalore al cambio BCE del giorno + commissione d'acquisto. Ricavo = controvalore al cambio BCE − commissione di vendita. Il cambio automatico (AutoFX) e i canoni non entrano nel calcolo fiscale, come nel rendiconto DEGIRO. Sui file di DEGIRO 2024 e 2025 il risultato torna al centesimo.
- **Minus**: si usano per 4 anni, a partire dalle più vecchie. Non si compensano con i dividendi.
- **Dividendi**: imposta 26% sul netto frontiera (predefinito), sul lordo come DEGIRO, oppure con credito dell'11% (posizione contenziosa). La scelta si fa in Impostazioni.
- **Simulatore**: calcola plusvalenza, minus usate, imposta e incasso netto, poi scrive l'ordine limite da inserire su DEGIRO. Avvisa anche se stai per vendere prima dello stacco di un dividendo.
- L'icona dell'occhio nasconde gli importi in euro (resta attiva finché non la riapri). Il simulatore mostra sempre i numeri.

Non sono un commercialista: per la dichiarazione verifica sempre i numeri con il tuo.
