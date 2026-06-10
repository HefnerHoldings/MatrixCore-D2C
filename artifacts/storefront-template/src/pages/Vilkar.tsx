import { useRoute } from "wouter";
import { DesignSlot } from "@/components/DesignSlot";
import { DesignSlotsProvider } from "@/components/DesignSlotsProvider";

// Task #845 — vilkår-siden støtter nå et valgfritt `:kind`-segment slik at
// vi kan publisere dedikerte vilkår per flyt (foreløpig kun
// `tilfredshets-undersokelse` for Ditt Selskap-undersøkelsen 2026, men
// strukturen er åpen for senere typer som /vilkar/abonnement osv.).

export default function Vilkar() {
  const [, params] = useRoute("/vilkar/:kind");
  const kind = params?.kind ?? null;

  if (kind === "tilfredshets-undersokelse") {
    return (
      <section data-testid="page-vilkar-tilfredshets-undersokelse">
        <p
          data-testid="badge-vilkar-utkast"
          style={{
            display: "inline-block",
            background: "#FFF3CD",
            color: "#7A5B00",
            border: "1px solid #E5C46B",
            padding: "4px 10px",
            borderRadius: 4,
            fontSize: 11,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            margin: "0 0 12px",
            fontWeight: 700,
          }}
        >
          UTKAST — ikke endelig publisert
        </p>
        <h1 data-testid="text-vilkar-title">
          Vilkår — Tilfredshets-undersøkelse <span style={{ color: "#7A5B00", fontSize: "0.6em", verticalAlign: "middle" }}>(UTKAST)</span>
        </h1>
        <p data-testid="text-vilkar-intro">
          Disse vilkårene gjelder Ditt Selskaps tilfredshets-undersøkelse 2026
          og tilbudene som kan utløses fra den (gavekort, billed- og
          videohonorar, samt 5&nbsp;000&nbsp;kr-årsforbruks-tilbud for
          ettårs-intervju).
        </p>

        <h2>1. Hvem kan delta</h2>
        <p>
          Undersøkelsen sendes som en personlig, signert engangslenke til
          kunder som har bestilt minst ett Ditt Selskap-produkt for ca. 30
          dager siden. Lenken kan kun brukes én gang og er gyldig i 21
          dager fra utsendelse.
        </p>

        <h2>2. Belønninger</h2>
        <ul>
          <li>
            <strong>100&nbsp;kr gavekort</strong> utstedes automatisk når
            undersøkelsen er fullført. Gavekortet kan brukes på tvers av
            vitapura.com, virena.no og jerngryter.no, og har 12 måneders
            gyldighet fra utstedelse.
          </li>
          <li>
            <strong>300&nbsp;kr</strong> for godkjent bilde-bidrag (før/etter,
            produkt-i-bruk eller lignende). Honorar utbetales som gavekort
            etter at bildet er godkjent av redaksjonen.
          </li>
          <li>
            <strong>500&nbsp;kr</strong> for godkjent video-bidrag
            (1–2&nbsp;min, anbefales hjemme i naturlig lys). Honorar
            utbetales som gavekort etter godkjenning.
          </li>
          <li>
            <strong>5&nbsp;000&nbsp;kr i årsforbruks-tilbud</strong> ved
            gjennomført ettårs-intervju (ca. 30–45 min, telefon eller video).
            Tilbudet leveres som personlig kupong-kode og må brukes innen
            12 måneder.
          </li>
        </ul>

        <h2>3. Bruk av svar</h2>
        <p>
          Svar brukes til produkt- og kommunikasjons-forbedring. Bilder,
          videoer og sitater kan brukes i Ditt Selskaps markedsføring kun med
          eksplisitt godkjenning, som du gir som del av bidraget. Du kan når
          som helst trekke samtykket ved å kontakte
          {" "}
          <a href="mailto:personvern@vitapura.com">personvern@vitapura.com</a>.
        </p>

        <h2>4. Personvern</h2>
        <p>
          Vi behandler dine svar i henhold til vår
          {" "}
          <a href="/personvern">personvernerklæring</a>. Dataminimering
          gjelder: vi spør kun om det vi trenger for å forbedre produktene
          og oppfylle eventuelle utbetalinger.
        </p>

        <h2>5. Ekskludering og misbruk</h2>
        <p>
          Ditt Selskap forbeholder seg retten til å ekskludere bidrag som er
          falske, plagiat, krenkende eller bryter åndsverkloven. I slike
          tilfeller utstedes ikke honorar og eventuelle utstedte gavekort
          kan trekkes tilbake.
        </p>

        <h2>6. Endringer</h2>
        <p>
          Disse vilkårene kan oppdateres. Ved vesentlige endringer informeres
          aktive deltakere på e-post.
        </p>
      </section>
    );
  }

  return (
    <DesignSlotsProvider surface="page:vilkar">
    <section data-testid="page-vilkar">
      <h1>Vilkår</h1>
      <DesignSlot id="vilkar-intro" label="Vilkår-intro" hint="Kort innledning før selve teksten." />
      <DesignSlot id="vilkar-body" label="Vilkår-tekst" hint="Hentes fra /articles/vilkar eller /legal/:kind i v2.">
        <p>
          Denne malen henter ikke vilkårene fra admin enda — i en ekte front
          vil <code>/api/storefront/v1/articles/vilkar</code> brukes (eller
          en dedikert <code>/api/storefront/v1/legal/:kind</code> i v2).
        </p>
        <p>
          Spesifikke vilkår er publisert under <code>/vilkar/&lt;kind&gt;</code>,
          f.eks. <a href="/vilkar/tilfredshets-undersokelse">tilfredshets-undersøkelse</a>.
        </p>
      </DesignSlot>
      <DesignSlot id="vilkar-contact" label="Vilkår-kontakt" hint="Hvem kontakter du for spørsmål om vilkår." />
    </section>
    </DesignSlotsProvider>
  );
}
