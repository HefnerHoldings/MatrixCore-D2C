# Varslingssystem — Verifisering og Toast-varsler

## What & Why
Admin-varslingssystemet (NotificationBell) har backend, API-endepunkter og UI-komponent ferdig, men tabellen manglet i databasen til nå. Nå som tabellen er opprettet, må systemet verifiseres ende-til-ende og utvides med toast-varsler for kritiske hendelser (svindel, WooCommerce-feil, pipeline-stopp).

## Done looks like
- Varsler fra auto-genererte artikler, svindelflagging og WooCommerce-feil dukker opp i bjelle-ikonet i admin-headeren
- Klikk på et varsel navigerer til riktig seksjon (f.eks. svindelvarsel → Salg → Svindel)
- "Merk alle som lest" fungerer og fjerner badge-tallet
- Kritiske varsler (fraud_flag, pipeline_stop, woo_error) viser en toast-notifikasjon i sanntid via WebSocket
- Uleste varsler viser rødt badge-tall i navigasjonen

## Out of scope
- Push-varsler til mobil/nettleser (Notification API)
- E-postvarsler til admin
- Brukerinnstillinger for varselpreferanser

## Tasks
1. **Verifisere eksisterende flyt** — Sikre at createAdminNotification faktisk skriver til DB, og at NotificationBell-komponenten henter og viser data korrekt.
2. **WebSocket-baserte toast-varsler** — Når en kritisk notifikasjon opprettes, sende en WebSocket-melding som trigger en visuell toast i admin UI.
3. **Varselkategorisering og ikon-mapping** — Sikre at alle 6 varseltyper (fraud_flag, woo_error, order_approval, article_review, goal_reached, pipeline_stop) har riktige ikoner og farger i NotificationBell.
4. **Tom-tilstand og feilhåndtering** — Vise "Ingen varsler" når listen er tom, og håndtere API-feil gracefullt.

## Relevant files
- `client/src/components/admin/NotificationBell.tsx`
- `server/notifications.ts`
- `server/routes/notifications.ts`
- `server/storage/system.ts:1-534`
- `server/scheduler/content-jobs.ts:630-640,1015-1025,1305-1315`
- `server/routes/orders.ts:300-340`
- `server/db.ts:263-284`
- `client/src/pages/admin/index.tsx:535-545`
