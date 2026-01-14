export const productConfig = {
  brandName: "VitaGlow",
  productName: "Premium Betakaroten",
  tagline: "Naturlig glød fra innsiden",
  price: 299,
  currency: "kr",
  servingsPerContainer: 60,
  dosageText: "1 kapsel daglig",
  
  activeIngredients: [
    { name: "Betakaroten", amount: "15 mg" },
    { name: "Vitamin E", amount: "12 mg (100%*)" },
    { name: "Kobber", amount: "1 mg (100%*)" }
  ],
  
  otherIngredients: "Solsikkeolje, gelatin (storfe), fuktighetsbevarende middel (glyserol), fargestoff (jernoksider).",
  
  dietaryFlags: [
    { label: "GMO-fri", icon: "Leaf" },
    { label: "Produsert i EU", icon: "Globe" },
    { label: "GMP-sertifisert", icon: "CheckCircle" },
    { label: "Laboratorietestet", icon: "Beaker" }
  ],
  
  manufacturingNotes: "Produsert under strenge kvalitetskrav i EU (GMP-standard).",
  shippingInfo: "Fri frakt ved kjøp av 2 pakker. 2-4 dagers leveringstid.",
  guarantees: "30 dagers fornøydgaranti",
  
  features: [
    {
      title: "Naturlig glød",
      description: "Bidrar til å vedlikeholde normal hud og støtter en varig, gyllen farge.",
      icon: "Sun"
    },
    {
      title: "Beskytter cellene",
      description: "Vitamin E og kobber bidrar til å beskytte cellene mot oksidativt stress.",
      icon: "Shield"
    },
    {
      title: "Enkel rutine",
      description: "Kun én kapsel om dagen er alt som skal til for optimal effekt.",
      icon: "Clock"
    }
  ],

  howItWorks: [
    {
      step: 1,
      title: "Ta én kapsel daglig",
      description: "Start gjerne 2-4 uker før sommeren eller ferien for best grunnlag."
    },
    {
      step: 2,
      title: "Oppbygging",
      description: "Betakaroten lagres i underhudsfettet og gir huden en gyllen undertone over tid."
    },
    {
      step: 3,
      title: "Vedlikehold",
      description: "Fortsett gjennom sesongen for å bevare gløden og støtte hudhelsen."
    }
  ],

  faq: [
    {
      question: "Blir jeg brun uten sol?",
      answer: "Betakaroten er et fargestoff som lagres i huden og kan gi en gyllen nyanse uavhengig av sol, men effekten er best synlig i kombinasjon med moderat soling. Det er ikke en selvbruner."
    },
    {
      question: "Beskytter dette mot solen?",
      answer: "Nei. Betakaroten er IKKE solbeskyttelse. Du må alltid bruke solkrem med SPF når du oppholder deg i solen."
    },
    {
      question: "Kan gravide bruke det?",
      answer: "Vi anbefaler alltid at gravide og ammende rådfører seg med lege før bruk av kosttilskudd."
    },
    {
      question: "Er det vegansk?",
      answer: "Denne varianten inneholder gelatin fra storfe og er derfor ikke vegansk. Se vår veganske variant hvis dette er viktig for deg."
    }
  ],
  
  reviews: [
    {
      name: "Camilla S.",
      rating: 5,
      text: "Elsker denne! Føler huden min ser mye friskere ut, selv på vinteren. Har brukt den fast i 2 år nå."
    },
    {
      name: "Julie A.",
      rating: 4,
      text: "Godt produkt som er lett å svelge. Synes jeg får raskere farge når solen først titter frem."
    },
    {
      name: "Martine H.",
      rating: 5,
      text: "Beste betakarotenet jeg har prøvd. Ingen oransje skjær, bare fin glød."
    }
  ],

  compliance: {
    showDisclaimer: true,
    disclaimerText: "Kosttilskudd erstatter ikke et variert kosthold. Anbefalt døgndose bør ikke overskrides. Oppbevares utilgjengelig for barn. Skal ikke brukes av barn under 11 år.",
    cantPromise: [
      "Erstatter ikke solkrem (SPF)",
      "Kurerer ikke hudsykdommer",
      "Gir ikke 'instant tan' over natten"
    ]
  }
};
