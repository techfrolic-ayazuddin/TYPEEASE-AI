/**
 * TypeEase AI - Romanized Hindi (Hinglish) lexicon.
 *
 * STRONG words are common Hindi words that rarely appear in English or other Latin-script languages.
 * WEAK words are Hindi words that are also common English/European words ("me", "to", "the", "par",
 * "hi", "so", "main", "se", "de"...): they count towards the Hindi-word ratio but never as evidence on
 * their own and count only half towards the Hindi-word ratio (so "the", "to", "is" in an English sentence do
 * not inflate it). Rule (see scoreHinglish): at least 2 strong matches and a Hindi-word ratio of at least 25 %.
 */

const STRONG_WORDS = `
mai mein maine mujhe mujhko mera meri mere hum humne humein hame hamein hamara hamari hamare humara humari humare
tum tumne tumhe tumhein tumko tumhara tumhari tumhare aap aapko aapka aapki aapke aapse aapne apna apni apne
woh wo vo voh usne usko uska uski uske usse unhe unhein unko unka unki unke unse unhone unhon yeh ye
isne isko iska iski iske isse inhe inko inka inki inke inse kaun kisi kisko kiska kiski kiske kisne kuch kuchh
sab sabko sabhi koi khud
hai hain hoon hu hun tha thi thay thhe hoga hogi honge hota hoti hote ho hua hui hue huye hona
raha rahi rahe rha rhi rhe rahega rahegi rahenge gaya gayi gaye gya gyi gye gayaa
kar karo karna karne karke karta karti karte karunga karungi karenge kiya kiye kiyaa kardo kardiya
diya diye dena dene deta deti dete dunga dungi denge dijiye
lena lene leta leti lete liya lunga lenge lijiye
jana jaana jaane jata jati jaate jaata jaati jao jaao jayega jayegi jaayega jaenge jaiye
aana aane aata aati aate aaya aayi aaye aao aaunga aayega aaiye
sakta sakti sakte sake sako chahiye chaahiye chahta chahti chahte
pata pta samajh samjha samjhi samjhe samjhao samjhana samjhiye
bolo bola boli bole bolna boliye kaho kaha kahi kahe kehna kehte kehta
suno suna sunna suniye dekho dekha dekhi dekhna dekhte dekhiye
milna mila mili mile milte milenge rakho rakha rakhna bhejo bheja bhejna bhej bhejiye
likho likha likhna padho padha padhna socho socha sochna
lagta lagti lagte laga lagi lage chalo chala chali chalte chalega chaliye
baitho ruko ruk rukiye bata batao bataya batana batayein bataiye puchho pucha poochna
khao khana piyo pina uthna banana banaya banao bana bani bane rehna raho reh
nahi nahin nhi nai mat haan ji bhi toh tho kya kyun kyon kyu kaise kaisa kaisi kab kahan kidhar
idhar udhar yahan wahan jab agar magar lekin aur ki ka ke ko tak bina saath sath liye wala wali wale
waala vala kyunki kyonki isliye phir fir abhi sirf bahut bohot bohut bahot zyada jyada kam
thoda thodi thode accha acha achha achhi acchi theek thik sahi galat bilkul zaroor jaroor shayad pakka
sach jaldi der baad pehle pahle kal aaj parso raat subah shaam din hafte mahine saal waqt samay baje
ghanta ghante roz hamesha kabhi aksar
kaam ghar dost yaar bhai behen didi bhaiya maa beta beti log logon aadmi ladka ladki paise paisa paani
chai cheez cheezein baat baatein sawal jawab dikkat pareshani mushkil madad zaroorat jarurat
kitna kitni kitne itna itni itne jitna utna sabse bada badi bade chhota chhoti naya nayi naye
purana purani pura puri poora poori khatam shuru tayyar taiyar khush dukh pyaar pyar dil dimaag
sahab kripya dhanyavad dhanyawad shukriya maaf maafi kijiye karein karen
ek teen chaar paanch das sau hazaar arre arey achanak zaruri jaruri
`;

/** Hindi words that are also frequent in English or other Latin-script languages: never strong evidence. */
const WEAK_WORDS = `
me to the par hi so main is us an in do di de da se na ya ab tab bas pe le lo man han papa mummy sir
madam char din mila bat bata are ban ghar log baje maa
`;

const toSet = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

export const WEAK = toSet(WEAK_WORDS);
/** Strong words exclude anything that is also listed as weak. */
export const STRONG = new Set([...toSet(STRONG_WORDS)].filter((w) => !WEAK.has(w)));

export const LEXICON_SIZE = STRONG.size + WEAK.size;

export interface HinglishScore {
  words: number;
  strong: number;
  weak: number;
  /** (strong + weak / 2) / words */
  ratio: number;
  isHinglish: boolean;
  /** 0..1 */
  confidence: number;
}

export const MIN_STRONG = 2;
export const MIN_RATIO = 0.25;
/** Ambiguous words are only half evidence of Hindi. */
export const WEAK_WEIGHT = 0.5;

/** Lower-case Latin words (apostrophes kept inside words). */
export function latinWords(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
}

export function scoreHinglish(words: string[]): HinglishScore {
  let strong = 0;
  let weak = 0;
  for (const word of words) {
    if (STRONG.has(word)) strong++;
    else if (WEAK.has(word)) weak++;
  }
  const ratioValue = words.length === 0 ? 0 : (strong + weak * WEAK_WEIGHT) / words.length;
  const isHinglish = strong >= MIN_STRONG && ratioValue >= MIN_RATIO;
  const confidence = isHinglish ? Math.min(0.99, 0.45 + ratioValue * 0.6 + Math.min(strong, 6) * 0.03) : 0;
  return { words: words.length, strong, weak, ratio: ratioValue, isHinglish, confidence };
}
