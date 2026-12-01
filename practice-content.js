const readingPassages = [
  {
    id: "a1-morning", level: "A1", title: "Aamu kotona", topic: "Daily life", register: "Standard Finnish",
    choiceTitle: { en: "A morning at home", my: "အိမ်မှာ မနက်ခင်း" },
    text: "Herään kello seitsemän. Juon lasin vettä ja keitän kahvia. Syön leipää ja omenan. Sitten avaan ikkunan. Ulkona sataa. Otan takin ja lähden töihin bussilla.",
    glossary: {
      herään: ["herätä", "I wake up"], seitsemän: ["seitsemän", "seven"], vettä: ["vesi", "water"],
      keitän: ["keittää", "I make (coffee)"], omenan: ["omena", "an apple"], sitten: ["sitten", "then"],
      ikkunan: ["ikkuna", "the window"], sataa: ["sataa", "it is raining"],
      töihin: ["työ", "to work"], bussilla: ["bussi", "by bus"]
    },
    check: ["Millä kertoja menee töihin?", ["Bussilla", "Junalla", "Kävellen"], 0]
  },
  {
    id: "a2-market", level: "A2", title: "Lauantai torilla", topic: "Food", register: "Standard Finnish",
    choiceTitle: { en: "Saturday at the market", my: "စနေနေ့ ဈေးထဲမှာ" },
    text: "Menimme lauantaina torille ostamaan vihanneksia. Torilla oli paljon ihmisiä, vaikka ilma oli viileä. Yksi myyjä antoi meidän maistaa omenamehua. Se oli niin hyvää, että ostimme pullon.\n\nKotimatkalla poikkesimme kirjastoon. Ystäväni palautti kaksi kirjaa. Minä löysin uuden keittokirjan ja päätin kokeilla sen ohjetta illalla.",
    glossary: {
      torille: ["tori", "to the market"], vihanneksia: ["vihannes", "vegetables"],
      vaikka: ["vaikka", "although"], viileä: ["viileä", "cool"], maistaa: ["maistaa", "to taste"],
      kotimatkalla: ["kotimatka", "on the way home"], poikkesimme: ["poiketa", "we stopped by"],
      palautti: ["palauttaa", "returned"], ohjetta: ["ohje", "a recipe"]
    },
    check: ["Mitä kertoja löysi kirjastosta?", ["Omenamehua", "Keittokirjan", "Kaksi kadonnutta kirjaa"], 1]
  },
  {
    id: "b1-library", level: "B1", title: "Kirjasto vai työhuone?", topic: "City life", register: "Standard Finnish",
    choiceTitle: { en: "Library or home office?", my: "စာကြည့်တိုက်လား၊ အိမ်က အလုပ်ခန်းလား" },
    text: "Kun aloitin etätyöt, kuvittelin nauttivani siitä, ettei aamuisin tarvitsisi lähteä mihinkään. Parin viikon kuluttua huomasin kuitenkin kaipaavani pientä kävelymatkaa. Päätin kokeilla työntekoa lähikirjastossa.\n\nEnsimmäisenä päivänä otin mukaani vain kannettavan tietokoneen ja kuulokkeet. Kirjastossa oli rauhallista, mutta kaikki pöydät olivat varattuja. Seuraavalla kerralla tulin aikaisemmin. Nyt käyn siellä kerran viikossa. Kotona hoidan puhelut, ja kirjastossa keskityn teksteihin, jotka vaativat enemmän aikaa.",
    glossary: {
      etätyöt: ["etätyö", "remote work"], nauttivani: ["nauttia", "that I would enjoy"],
      kuluttua: ["kuluttua", "later"], kaipaavani: ["kaivata", "that I missed"],
      lähikirjastossa: ["lähikirjasto", "at the local library"], kuulokkeet: ["kuuloke", "headphones"],
      varattuja: ["varattu", "occupied"], keskityn: ["keskittyä", "I focus"], vaativat: ["vaatia", "need"]
    },
    check: ["Mitä kertoja tekee yleensä kotona?", ["Varaa kirjaston pöydän", "Lukee kaikki tekstit", "Hoitaa puhelut"], 2]
  },
  {
    id: "b2-courtyard", level: "B2", title: "Yhteinen piha", topic: "Neighbourhood", register: "Standard Finnish",
    choiceTitle: { en: "A shared courtyard", my: "အတူသုံးသော ခြံဝင်း" },
    text: "Taloyhtiömme pihalla on vuosien ajan ollut nurkkaus, jota kukaan ei juuri käytä. Kun ehdotin sinne yhteistä viljelylaatikkoa, osa naapureista innostui heti. Toiset puolestaan epäilivät, että hoito jäisi lopulta yhden ihmisen vastuulle. Huoli oli perusteltu: aikaisemminkin yhteiset hankkeet olivat hiipuneet alkuinnostuksen jälkeen.\n\nSovimme siksi, että kokeilu kestää vain yhden kesän ja että kasteluvuorot merkitään näkyviin. Laatikkoa hoiti lopulta useampi asukas kuin olimme odottaneet. Merkittävin muutos ei silti näkynyt sadon määrässä. Pihalla alettiin vaihtaa kuulumisia, vaikka ennen olimme tuskin tervehtineet toisiamme.",
    glossary: {
      taloyhtiömme: ["taloyhtiö", "our housing company"], viljelylaatikkoa: ["viljelylaatikko", "a planter box"],
      puolestaan: ["puolestaan", "for their part"], vastuulle: ["vastuu", "someone’s responsibility"],
      perusteltu: ["perusteltu", "justified"], hiipuneet: ["hiipua", "faded away"],
      alkuinnostuksen: ["alkuinnostus", "initial enthusiasm"], kasteluvuorot: ["kasteluvuoro", "watering shifts"],
      kuulumisia: ["kuulumiset", "news about one another"], tuskin: ["tuskin", "hardly"]
    },
    check: ["Mikä oli kertojan mielestä tärkein muutos?", ["Naapurit alkoivat jutella.", "Sadosta tuli suuri.", "Pihalle rakennettiin monta laatikkoa."], 0]
  },
  {
    id: "c1-silence", level: "C1", title: "Hiljaisuuden merkitys", topic: "Conversation", register: "Standard Finnish",
    choiceTitle: { en: "The meaning of silence", my: "တိတ်ဆိတ်ခြင်း၏ အဓိပ္ပာယ်" },
    text: "Kokouksissa hiljaisuus tulkitaan helposti joko suostumukseksi tai välinpitämättömyydeksi. Kumpikin tulkinta perustuu kuitenkin oletukseen, että osallistujat ilmaisisivat eriävän näkemyksensä heti, jos sellainen olisi. Käytännössä puheenvuoron ottaminen voi edellyttää paitsi harkinta-aikaa myös varmuutta siitä, ettei keskeneräistä ajatusta tyrmätä.\n\nEräässä työryhmässä pyysimme osallistujia kirjaamaan ensimmäiset ajatuksensa ennen keskustelua. Menettely tuntui aluksi kömpelöltä, mutta se teki erimielisyyksistä näkyviä aiemmin kuin tavallinen keskustelu. Muutos ei poistanut tarvetta väitellä. Se muutti sitä, kenen näkökulmasta väittely ylipäätään alkoi. Olennaista ei siis ollut hiljaisuuden murtaminen, vaan sellaisen tilan järjestäminen, jossa hiljaisuus sai merkitä myös harkintaa.",
    glossary: {
      suostumukseksi: ["suostumus", "as consent"], välinpitämättömyydeksi: ["välinpitämättömyys", "as indifference"],
      eriävän: ["eriävä", "dissenting"], edellyttää: ["edellyttää", "to require"],
      harkinta: ["harkinta", "deliberation"], tyrmätä: ["tyrmätä", "to dismiss out of hand"],
      menettely: ["menettely", "procedure"], kömpelöltä: ["kömpelö", "clumsy"],
      ylipäätään: ["ylipäätään", "in the first place"], olennaista: ["olennainen", "essential"]
    },
    check: ["Mikä oli kirjoittamisen tärkein vaikutus?", ["Keskustelua ei enää tarvittu.", "Eri näkökulmat tulivat aiemmin esiin.", "Kaikki hyväksyivät saman ehdotuksen."], 1]
  }
];

const speakingCards = [
  { id: "a1-name", level: "A1", prompt: "Mikä sun nimi on?", cue: "What’s your name?", answer: "Mun nimi on Aino.", seconds: 6 },
  { id: "a1-home", level: "A1", prompt: "Missä sä asut?", cue: "Where do you live?", answer: "Mä asun Tampereella.", seconds: 6 },
  { id: "a1-coffee", level: "A1", prompt: "Haluutko kahvia vai teetä?", cue: "Would you like coffee or tea?", answer: "Mä haluaisin teetä, kiitos.", seconds: 7 },
  { id: "a1-time", level: "A1", prompt: "Mihin aikaan sä heräät?", cue: "What time do you wake up?", answer: "Mä herään seitsemältä.", seconds: 7 },
  { id: "a1-work", level: "A1", prompt: "Miten sä meet töihin?", cue: "How do you get to work?", answer: "Mä meen bussilla.", seconds: 7 },
  { id: "a2-tomorrow", level: "A2", prompt: "Mitä sä teet huomenna?", cue: "What are you doing tomorrow?", answer: "Mä meen töihin ja illalla mä nään kaveria.", seconds: 10 },
  { id: "a2-yesterday", level: "A2", prompt: "Mitä sä teit eilen illalla?", cue: "What did you do last night?", answer: "Mä kävin kaupassa ja tein kotona ruokaa.", seconds: 10 },
  { id: "b1-recommend", level: "B1", prompt: "Mitä paikkaa suosittelisit kaverille sun kotikaupungissa?", cue: "What place in your hometown would you recommend to a friend?", answer: "Mä suosittelisin kaupunginkirjastoa, koska siellä voi lukea rauhassa ja käydä samalla kahvilla.", seconds: 15 },
  { id: "b1-plan", level: "B1", prompt: "Mitä tekisit, jos junasi peruttaisiin?", cue: "What would you do if your train were cancelled?", answer: "Katsoisin ensin, milloin seuraava juna lähtee. Jos joutuisin odottamaan pitkään, selvittäisin bussiyhteydet.", seconds: 17 },
  { id: "b2-opinion", level: "B2", prompt: "Miten parantaisit sun asuinalueen viihtyvyyttä?", cue: "How would you make your neighbourhood more pleasant?", answer: "Lisäisin penkkejä ja istutuksia. Silloin ihmisillä olisi enemmän syitä pysähtyä juttelemaan.", seconds: 20 },
  { id: "b2-tradeoff", level: "B2", prompt: "Pitäisikö etätyötä tehdä enemmän? Perustele vastauksesi.", cue: "Should people work remotely more often? Explain why.", answer: "Etätyö sopii keskittymistä vaativiin tehtäviin, mutta uusien työntekijöiden perehdytyksessä kasvokkain tapaaminen voi olla hyödyllistä.", seconds: 22 },
  { id: "c1-silence", level: "C1", prompt: "Milloin hiljaisuus voi edistää keskustelua?", cue: "When can silence help a discussion?", answer: "Hiljaisuus voi antaa aikaa harkita, etenkin jos aihe on vaikea. Jos hiljaisuus kuitenkin tulkitaan suostumukseksi, tärkeä erimielisyys voi jäädä huomaamatta.", seconds: 26 },
  { id: "c1-change", level: "C1", prompt: "Miten arvioisit, onko yhteinen kokeilu onnistunut?", cue: "How would you assess whether a shared experiment succeeded?", answer: "Vertaisin tuloksia alkuperäisiin tavoitteisiin ja selvittäisin, kenen näkökulmasta kokeilu toimi. Mittareiden rinnalle tarvitaan osallistujien kokemuksia.", seconds: 26 }
];
