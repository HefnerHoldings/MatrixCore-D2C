export const productConfig = {
  brandName: "Ditt Produkt",
  productName: "Ditt Produkt",
  tagline: "Opplev den gylne standarden innen hudpleie",
  price: 349,
  currency: "kr",
  servingsPerContainer: 60,
  dosageText: "2 tabletter daglig, tas med mat",
  
  activeIngredients: [
    { name: "Kollagen", amount: "300 mg" },
    { name: "Vitamin C", amount: "200 mg (250%*)" },
    { name: "Betakaroten", amount: "20 mg" },
    { name: "Vitamin E", amount: "12 mg (100%*)" },
    { name: "Sink", amount: "10 mg (100%*)" },
    { name: "Biotin", amount: "200 µg (100%*)" },
    { name: "Selen", amount: "100 µg (100%*)" },
    { name: "Piperin", amount: "1.5 mg" },
    { name: "Kobber", amount: "1 mg (100%*)" }
  ],
  
  otherIngredients: "Fyllstoffer (dikalsiumfosfat, mikrokrystallinsk cellulose), fargestoffer (svart gulrotjuicepulver, gurkemeieekstrakt), klumpeforebyggende middel (kryssbundet natriumkarboksymetylcellulose, silikondioksid, magnesiumsalter av fettsyrer), overflatebehandlingsmidler (hydroksypropylmetylcellulose og glyserol).",
  
  dietaryFlags: [
    { label: "Premium Quality", icon: "Star" },
    { label: "Hair, Skin & Nails", icon: "Sparkles" },
    { label: "21 Active Ingredients", icon: "FlaskConical" },
    { label: "High Potency", icon: "Zap" }
  ],
  
  manufacturingNotes: "Utviklet av VitaPura med fokus på 'Deep & Golden Tan'.",
  shippingInfo: "Lynrask levering. Fri frakt over 500kr.",
  guarantees: "100% Fornøydgaranti",
  
  features: [
    {
      title: "Deep & Golden Tan",
      description: "Den unike formuleringen i Ditt Produkt er designet for å gi en dypere og mer varig glød enn tradisjonelle betakaroten-tilskudd.",
      icon: "Sun"
    },
    {
      title: "Radiating Beauty",
      description: "Beriket med biotin og sink som ikke bare gir farge, men styrker både hud og hår fra innsiden.",
      icon: "Sparkles"
    },
    {
      title: "Maksimal opptak",
      description: "Høykonsentrert kilde til betakaroten kombinert med kobber for optimal pigmentering.",
      icon: "Zap"
    }
  ],

  howItWorks: [
    {
      step: 1,
      title: "Forberedelse",
      description: "Start med Ditt Produkt 3-6 uker før soling for å bygge opp pigmentlagrene."
    },
    {
      step: 2,
      title: "Aktivering",
      description: "Når solen treffer huden, bidrar betakarotenet og kobberet til en raskere, dypere farge."
    },
    {
      step: 3,
      title: "Bevaring",
      description: "Fortsett inntaket for å beholde den gylne gløden lenge etter sesongen er over."
    }
  ],

  faq: [
    {
      question: "Hvordan tar jeg Ditt Produkt?",
      answer: "Anbefalt dose er 2 tabletter daglig, tas med mat. Svelges hel med et glass vann. Matfett øker opptaket av fettløselige vitaminer som betakaroten og vitamin E."
    },
    {
      question: "Hvor lenge før soling bør jeg starte?",
      answer: "Vi anbefaler å starte med Ditt Produkt 2-4 uker før du skal eksponeres for sterk sol. Dette gir kroppen tid til å bygge opp lagrene av betakaroten for optimal beskyttelse og farge."
    },
    {
      question: "Blir jeg oransje av Ditt Produkt?",
      answer: "Nei. Ditt Produkt bruker naturlig betakaroten fra 'Gold Source' kilder og inneholder 'Black Carrot' ekstrakt som har en dypere og mørkere pigmentering enn andre kilder. Ditt Produkt gir en dyp, gyllen brunfarge, ikke den oransje tonen man ofte forbinder med billigere, syntetiske alternativer."
    },
    {
      question: "Hjelper det mot soleksem?",
      answer: "Mange av våre kunder rapporterer om betydelig bedring av soleksem ved bruk av Ditt Produkt. Betakaroten fungerer som en naturlig solbeskyttelse innenfra, men erstatter ikke solkrem."
    },
    {
      question: "Kan jeg bruke Ditt Produkt hele året?",
      answer: "Ja, absolutt! Mange bruker Ditt Produkt gjennom hele året for å opprettholde en sunn glød, spesielt gjennom vinterhalvåret når huden ofte blir blek og gusten."
    },
    {
      question: "Inneholder det allergener?",
      answer: "Ditt Produkt er fritt for gluten, laktose og sukker. Produktet inneholder kollagen fra storfe. Produsert under strenge kvalitetskrav i EU-godkjent GMP-fabriek."
    },
    {
      question: "Er det trygt for gravide og ammende?",
      answer: "Selv om ingrediensene er naturlige, anbefaler vi alltid at gravide og ammende rådfører seg med lege før bruk av kosttilskudd, for å være på den sikre siden."
    }
  ],
  
  reviews: [
    {
      name: "Camilla R.",
      rating: 5,
      text: "Jeg har prøvd mange typer betakaroten, men Ditt Produkt er den første som faktisk gir en dyp brunfarge uten oransje skjær. Elsker at den også gjør håret og neglene sterkere!"
    },
    {
      name: "Silje, Hudpleier",
      rating: 5,
      text: "Jeg anbefaler Ditt Produkt til alle mine kunder. Kombinasjonen med Biotin gjør underverker for huden og gir en fantastisk glød."
    },
    {
      name: "Marie L.",
      rating: 5,
      text: "Fantastisk produkt! Fikk raskt farge i syden, og den holdt seg lenge etter at jeg kom hjem. Pluss for at tablettene er lette å svelge."
    }
  ],

  compliance: {
    showDisclaimer: true,
    disclaimerText: "Kosttilskudd erstatter ikke et variert kosthold. Anbefalt døgndose bør ikke overskrides. Oppbevares utilgjengelig for barn.",
    cantPromise: [
      "Erstatter ikke solkrem",
      "Beskytter ikke mot solbrenthet",
      "Resultater kan variere"
    ]
  }
};
