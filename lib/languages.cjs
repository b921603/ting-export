'use strict';
/* 249-language global content & UI locale registry (UMD: Node + Browser).
 * Covers Google Translate's full 249-language catalog (classic + 2024 expansion + script/region variants)
 * with BCP-47 canonicalization, RTL/BiDi metadata, and fast prefix/native search. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TingLanguages = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Compact tuple format: [code, gtCode, en, native, isRtl(0|1), aliases?]
  const RAW = [
    ['ab', 'ab', 'Abkhaz', 'Аҧсуа бызшәа', 0],
    ['ace', 'ace', 'Acehnese', 'Bahsa Acèh', 0],
    ['ach', 'ach', 'Acholi', 'Lwo', 0],
    ['aa', 'aa', 'Afar', 'Qafar af', 0],
    ['af', 'af', 'Afrikaans', 'Afrikaans', 0],
    ['sq', 'sq', 'Albanian', 'Shqip', 0],
    ['alz', 'alz', 'Alur', 'Dho-Alur', 0],
    ['am', 'am', 'Amharic', 'አማርኛ', 0],
    ['ar', 'ar', 'Arabic', 'العربية', 1, ['arb', 'ar-SA', 'ar-EG']],
    ['hy', 'hy', 'Armenian', 'Հայերեն', 0],
    ['as', 'as', 'Assamese', 'অসমীয়া', 0],
    ['av', 'av', 'Avar', 'Авар мацӏ', 0],
    ['awa', 'awa', 'Awadhi', 'अवधी', 0],
    ['ay', 'ay', 'Aymara', 'Aymar aru', 0],
    ['az', 'az', 'Azerbaijani', 'Azərbaycan dili', 0],
    ['ban', 'ban', 'Balinese', 'Basa Bali', 0],
    ['bal', 'bal', 'Baluchi', 'بلوچی', 1],
    ['bm', 'bm', 'Bambara', 'Bamanankan', 0],
    ['bci', 'bci', 'Baoulé', 'Wawle', 0],
    ['ba', 'ba', 'Bashkir', 'Башҡорт теле', 0],
    ['eu', 'eu', 'Basque', 'Euskara', 0],
    ['btx', 'btx', 'Batak Karo', 'Cakap Karo', 0],
    ['bts', 'bts', 'Batak Simalungun', 'Sahap Simalungun', 0],
    ['bbc', 'bbc', 'Batak Toba', 'Hata Batak Toba', 0],
    ['be', 'be', 'Belarusian', 'Беларуская', 0],
    ['bem', 'bem', 'Bemba', 'Ichibemba', 0],
    ['bn', 'bn', 'Bengali', 'বাংলা', 0],
    ['bew', 'bew', 'Betawi', 'Bahasa Betawi', 0],
    ['bho', 'bho', 'Bhojpuri', 'भोजपुरी', 0],
    ['bik', 'bik', 'Bikol', 'Bikol', 0],
    ['bs', 'bs', 'Bosnian', 'Bosanski', 0],
    ['br', 'br', 'Breton', 'Brezhoneg', 0],
    ['bg', 'bg', 'Bulgarian', 'Български', 0],
    ['bua', 'bua', 'Buryat', 'Буряад хэлэн', 0],
    ['yue', 'yue', 'Cantonese', '廣東話', 0, ['zh-yue']],
    ['ca', 'ca', 'Catalan', 'Català', 0],
    ['ceb', 'ceb', 'Cebuano', 'Cebuano', 0],
    ['ch', 'ch', 'Chamorro', 'Chamoru', 0],
    ['ce', 'ce', 'Chechen', 'Нохчийн мотт', 0],
    ['ny', 'ny', 'Chichewa', 'Chichewa', 0, ['nya']],
    ['zh-Hans', 'zh-CN', 'Chinese (Simplified)', '简体中文', 0, ['zh', 'zh-CN', 'zh-SG', 'zh-CHS']],
    ['zh-Hant', 'zh-TW', 'Chinese (Traditional)', '繁體中文', 0, ['zh-TW', 'zh-HK', 'zh-MO', 'zh-CHT']],
    ['chk', 'chk', 'Chuukese', 'Chuukese', 0],
    ['cv', 'cv', 'Chuvash', 'Чӑвашла', 0],
    ['co', 'co', 'Corsican', 'Corsu', 0],
    ['crh', 'crh', 'Crimean Tatar (Cyrillic)', 'Къырымтатар тили', 0, ['crh-Cyrl']],
    ['crh-Latn', 'crh-Latn', 'Crimean Tatar (Latin)', 'Qırımtatar tili', 0],
    ['hr', 'hr', 'Croatian', 'Hrvatski', 0],
    ['cs', 'cs', 'Czech', 'Čeština', 0],
    ['da', 'da', 'Danish', 'Dansk', 0],
    ['prs', 'fa-AF', 'Dari', 'دری', 1, ['fa-AF']],
    ['dv', 'dv', 'Dhivehi', 'ދިވެހި', 1],
    ['din', 'din', 'Dinka', 'Thuɔŋjäŋ', 0],
    ['doi', 'doi', 'Dogri', 'डोगरी', 0],
    ['dov', 'dov', 'Dombe', 'Dombe', 0],
    ['nl', 'nl', 'Dutch', 'Nederlands', 0],
    ['dyu', 'dyu', 'Dyula', 'Julakan', 0],
    ['dz', 'dz', 'Dzongkha', 'རྫོང་ཁ', 0],
    ['en', 'en', 'English', 'English', 0, ['en-US', 'en-GB', 'en-AU']],
    ['eo', 'eo', 'Esperanto', 'Esperanto', 0],
    ['et', 'et', 'Estonian', 'Eesti', 0],
    ['ee', 'ee', 'Ewe', 'Eʋegbe', 0],
    ['fo', 'fo', 'Faroese', 'Føroyskt', 0],
    ['fj', 'fj', 'Fijian', 'Vosa Vakaviti', 0],
    ['tl', 'tl', 'Filipino (Tagalog)', 'Filipino', 0, ['fil']],
    ['fi', 'fi', 'Finnish', 'Suomi', 0],
    ['fon', 'fon', 'Fon', 'Fɔngbè', 0],
    ['fr', 'fr', 'French', 'Français', 0, ['fr-FR', 'fr-CA']],
    ['fy', 'fy', 'Frisian', 'Frysk', 0],
    ['fur', 'fur', 'Friulian', 'Furlan', 0],
    ['ff', 'ff', 'Fulani', 'Fulfulde', 0],
    ['gaa', 'gaa', 'Ga', 'Gã', 0],
    ['gl', 'gl', 'Galician', 'Galego', 0],
    ['ka', 'ka', 'Georgian', 'ქართული', 0],
    ['de', 'de', 'German', 'Deutsch', 0, ['de-DE', 'de-AT', 'de-CH']],
    ['el', 'el', 'Greek', 'Ελληνικά', 0],
    ['gn', 'gn', 'Guarani', 'Avañeʼẽ', 0],
    ['gu', 'gu', 'Gujarati', 'ગુજરાતી', 0],
    ['ht', 'ht', 'Haitian Creole', 'Kreyòl ayisyen', 0],
    ['cnh', 'cnh', 'Hakha Chin', 'Laiholh', 0],
    ['ha', 'ha', 'Hausa', 'Hausa', 0],
    ['haw', 'haw', 'Hawaiian', 'ʻŌlelo Hawaiʻi', 0],
    ['he', 'iw', 'Hebrew', 'עברית', 1, ['iw']],
    ['hil', 'hil', 'Hiligaynon', 'Hiligaynon', 0],
    ['hi', 'hi', 'Hindi', 'हिन्दी', 0],
    ['hmn', 'hmn', 'Hmong', 'Hmoob', 0],
    ['hu', 'hu', 'Hungarian', 'Magyar', 0],
    ['hrx', 'hrx', 'Hunsrik', 'Hunsrik', 0],
    ['iba', 'iba', 'Iban', 'Jaku Iban', 0],
    ['is', 'is', 'Icelandic', 'Íslenska', 0],
    ['ig', 'ig', 'Igbo', 'Igbo', 0],
    ['ilo', 'ilo', 'Ilocano', 'Ilokano', 0],
    ['id', 'id', 'Indonesian', 'Bahasa Indonesia', 0, ['in']],
    ['iu-Latn', 'iu-Latn', 'Inuktitut (Latin)', 'Inuktitut', 0],
    ['iu', 'iu', 'Inuktitut (Syllabics)', 'ᐃᓄᒃᑎᑐᑦ', 0],
    ['ga', 'ga', 'Irish', 'Gaeilge', 0],
    ['it', 'it', 'Italian', 'Italiano', 0],
    ['jam', 'jam', 'Jamaican Patois', 'Patwa', 0],
    ['ja', 'ja', 'Japanese', '日本語', 0],
    ['jv', 'jw', 'Javanese', 'Basa Jawa', 0, ['jw']],
    ['kac', 'kac', 'Jingpo', 'Jinghpaw', 0],
    ['kl', 'kl', 'Kalaallisut', 'Kalaallisut', 0],
    ['kn', 'kn', 'Kannada', 'ಕನ್ನಡ', 0],
    ['kr', 'kr', 'Kanuri', 'Kanuri', 0],
    ['pam', 'pam', 'Kapampangan', 'Kapampangan', 0],
    ['ks', 'ks', 'Kashmiri', 'کٲشُر', 1],
    ['kk', 'kk', 'Kazakh', 'Қазақ тілі', 0],
    ['kha', 'kha', 'Khasi', 'Khasi', 0],
    ['km', 'km', 'Khmer', 'ខ្មែរ', 0],
    ['cgg', 'cgg', 'Kiga', 'Rukiga', 0],
    ['kg', 'kg', 'Kikongo', 'Kikongo', 0],
    ['rw', 'rw', 'Kinyarwanda', 'Ikinyarwanda', 0],
    ['ktu', 'ktu', 'Kituba', 'Kituba', 0],
    ['trp', 'trp', 'Kokborok', 'Kokborok', 0],
    ['kv', 'kv', 'Komi', 'Коми кыв', 0],
    ['gom', 'gom', 'Konkani', 'कोंकणी', 0],
    ['ko', 'ko', 'Korean', '한국어', 0],
    ['kri', 'kri', 'Krio', 'Krio', 0],
    ['ku', 'ku', 'Kurdish (Kurmanji)', 'Kurdî', 0, ['kmr']],
    ['ckb', 'ckb', 'Kurdish (Sorani)', 'کوردیی ناوەندی', 1],
    ['ky', 'ky', 'Kyrgyz', 'Кыргызча', 0],
    ['lo', 'lo', 'Lao', 'ລາວ', 0],
    ['ltg', 'ltg', 'Latgalian', 'Latgalīšu', 0],
    ['la', 'la', 'Latin', 'Latina', 0],
    ['lv', 'lv', 'Latvian', 'Latviešu', 0],
    ['lij', 'lij', 'Ligurian', 'Ligure', 0],
    ['li', 'li', 'Limburgish', 'Limburgs', 0],
    ['ln', 'ln', 'Lingala', 'Lingála', 0],
    ['lt', 'lt', 'Lithuanian', 'Lietuvių', 0],
    ['lmo', 'lmo', 'Lombard', 'Lombard', 0],
    ['lg', 'lg', 'Luganda', 'Luganda', 0],
    ['luo', 'luo', 'Luo', 'Dholuo', 0],
    ['lb', 'lb', 'Luxembourgish', 'Lëtzebuergesch', 0],
    ['mk', 'mk', 'Macedonian', 'Македонски', 0],
    ['mad', 'mad', 'Madurese', 'Bhâsa Madhurâ', 0],
    ['mai', 'mai', 'Maithili', 'मैथिली', 0],
    ['mak', 'mak', 'Makassar', 'Basa Mangkasara', 0],
    ['mg', 'mg', 'Malagasy', 'Malagasy', 0],
    ['ms', 'ms', 'Malay', 'Bahasa Melayu', 0],
    ['ms-Arab', 'ms-Arab', 'Malay (Jawi)', 'بهاس ملايو', 1],
    ['ml', 'ml', 'Malayalam', 'മലയാളം', 0],
    ['mt', 'mt', 'Maltese', 'Malti', 0],
    ['mam', 'mam', 'Mam', 'Qyol Mam', 0],
    ['gv', 'gv', 'Manx', 'Gaelg', 0],
    ['mi', 'mi', 'Maori', 'Te Reo Māori', 0],
    ['mr', 'mr', 'Marathi', 'मराठी', 0],
    ['mh', 'mh', 'Marshallese', 'Kajin M̧ajeļ', 0],
    ['mwr', 'mwr', 'Marwadi', 'मारवाड़ी', 0],
    ['mfe', 'mfe', 'Mauritian Creole', 'Kreol Morisien', 0],
    ['chm', 'chm', 'Meadow Mari', 'Олык марий', 0],
    ['mni-Mtei', 'mni-Mtei', 'Meiteilon (Manipuri)', 'ꯃꯩꯇꯩꯂꯣꯟ', 0, ['mni']],
    ['min', 'min', 'Minang', 'Baso Minangkabau', 0],
    ['lus', 'lus', 'Mizo', 'Mizo ṭawng', 0],
    ['mn', 'mn', 'Mongolian', 'Монгол', 0],
    ['my', 'my', 'Myanmar (Burmese)', 'မြန်မာ', 0],
    ['nhe', 'nhe', 'Nahuatl (Eastern Huasteca)', 'Nahuatl', 0],
    ['ndc-ZW', 'ndc-ZW', 'Ndau', 'Chindau', 0, ['ndc']],
    ['nr', 'nr', 'Ndebele (South)', 'isiNdebele', 0],
    ['new', 'new', 'Nepal Bhasa (Newari)', 'नेपाल भाषा', 0],
    ['ne', 'ne', 'Nepali', 'नेपाली', 0],
    ['nqo', 'bm-Nkoo', 'NKo', 'ߒߞߏ', 1, ['bm-Nkoo']],
    ['nb', 'no', 'Norwegian', 'Norsk', 0, ['no', 'nn']],
    ['nus', 'nus', 'Nuer', 'Thok Naath', 0],
    ['oc', 'oc', 'Occitan', 'Occitan', 0],
    ['or', 'or', 'Odia (Oriya)', 'ଓଡ଼ିଆ', 0],
    ['om', 'om', 'Oromo', 'Afaan Oromoo', 0],
    ['os', 'os', 'Ossetian', 'Ирон æвзаг', 0],
    ['pag', 'pag', 'Pangasinan', 'Pangasinan', 0],
    ['pap', 'pap', 'Papiamento', 'Papiamentu', 0],
    ['ps', 'ps', 'Pashto', 'پښتو', 1],
    ['fa', 'fa', 'Persian', 'فارسی', 1],
    ['pl', 'pl', 'Polish', 'Polski', 0],
    ['pt', 'pt', 'Portuguese (Brazil)', 'Português (Brasil)', 0, ['pt-BR']],
    ['pt-PT', 'pt-PT', 'Portuguese (Portugal)', 'Português (Portugal)', 0],
    ['pa', 'pa', 'Punjabi (Gurmukhi)', 'ਪੰਜਾਬੀ', 0, ['pa-Guru']],
    ['pa-Arab', 'pa-Arab', 'Punjabi (Shahmukhi)', 'پنجابی', 1],
    ['qu', 'qu', 'Quechua', 'Runasimi', 0],
    ['kek', 'kek', 'Qʼeqchiʼ', 'Qʼeqchiʼ', 0],
    ['rom', 'rom', 'Romani', 'Romani čhib', 0],
    ['ro', 'ro', 'Romanian', 'Română', 0, ['mo']],
    ['rn', 'rn', 'Rundi', 'Ikirundi', 0],
    ['ru', 'ru', 'Russian', 'Русский', 0],
    ['se', 'se', 'Sami (North)', 'Davvisámegiella', 0],
    ['sm', 'sm', 'Samoan', 'Gagana Samoa', 0],
    ['sg', 'sg', 'Sango', 'Yângâ tî sängö', 0],
    ['sa', 'sa', 'Sanskrit', 'संस्कृतम्', 0],
    ['sat-Latn', 'sat-Latn', 'Santali (Latin)', 'Santali', 0],
    ['sat', 'sat', 'Santali (Ol Chiki)', 'ᱥᱟᱱᱛᱟᱲᱤ', 0, ['sat-Olck']],
    ['gd', 'gd', 'Scots Gaelic', 'Gàidhlig', 0],
    ['nso', 'nso', 'Sepedi', 'Sepedi', 0],
    ['sr', 'sr', 'Serbian', 'Српски', 0],
    ['st', 'st', 'Sesotho', 'Sesotho', 0],
    ['crs', 'crs', 'Seychellois Creole', 'Kreol Seselwa', 0],
    ['shn', 'shn', 'Shan', 'လိၵ်ႈတႆး', 0],
    ['sn', 'sn', 'Shona', 'ChiShona', 0],
    ['scn', 'scn', 'Sicilian', 'Sicilianu', 0],
    ['szl', 'szl', 'Silesian', 'Ślōnski', 0],
    ['sd', 'sd', 'Sindhi', 'سنڌي', 1],
    ['si', 'si', 'Sinhala', 'සිංහල', 0],
    ['sk', 'sk', 'Slovak', 'Slovenčina', 0],
    ['sl', 'sl', 'Slovenian', 'Slovenščina', 0],
    ['so', 'so', 'Somali', 'Soomaali', 0],
    ['es', 'es', 'Spanish', 'Español', 0, ['es-ES', 'es-MX', 'es-419']],
    ['su', 'su', 'Sundanese', 'Basa Sunda', 0],
    ['sus', 'sus', 'Susu', 'Sosoxui', 0],
    ['sw', 'sw', 'Swahili', 'Kiswahili', 0],
    ['ss', 'ss', 'Swati', 'siSwati', 0],
    ['sv', 'sv', 'Swedish', 'Svenska', 0],
    ['ty', 'ty', 'Tahitian', 'Reo Tahiti', 0],
    ['tg', 'tg', 'Tajik', 'Тоҷикӣ', 0],
    ['ber-Latn', 'ber-Latn', 'Tamazight', 'Tamaziɣt', 0, ['tzm']],
    ['ber', 'ber', 'Tamazight (Tifinagh)', 'ⵜⴰⵎⴰⵣⵉⵖⵜ', 0, ['ber-Tfng']],
    ['ta', 'ta', 'Tamil', 'தமிழ்', 0],
    ['tt', 'tt', 'Tatar', 'Татарча', 0],
    ['te', 'te', 'Telugu', 'తెలుగు', 0],
    ['tet', 'tet', 'Tetum', 'Tetun', 0],
    ['th', 'th', 'Thai', 'ไทย', 0],
    ['bo', 'bo', 'Tibetan', 'བོད་སྐད', 0],
    ['ti', 'ti', 'Tigrinya', 'ትግርኛ', 0],
    ['tiv', 'tiv', 'Tiv', 'Tiv', 0],
    ['tpi', 'tpi', 'Tok Pisin', 'Tok Pisin', 0],
    ['to', 'to', 'Tongan', 'Lea faka-Tonga', 0],
    ['lua', 'lua', 'Tshiluba', 'Tshiluba', 0],
    ['ts', 'ts', 'Tsonga', 'Xitsonga', 0],
    ['tn', 'tn', 'Tswana', 'Setswana', 0],
    ['tcy', 'tcy', 'Tulu', 'ತುಳು', 0],
    ['tum', 'tum', 'Tumbuka', 'ChiTumbuka', 0],
    ['tr', 'tr', 'Turkish', 'Türkçe', 0],
    ['tk', 'tk', 'Turkmen', 'Türkmençe', 0],
    ['tyv', 'tyv', 'Tuvan', 'Тыва дыл', 0],
    ['ak', 'ak', 'Twi (Akan)', 'Twi', 0, ['tw']],
    ['udm', 'udm', 'Udmurt', 'Удмурт кыл', 0],
    ['uk', 'uk', 'Ukrainian', 'Українська', 0],
    ['ur', 'ur', 'Urdu', 'اردو', 1],
    ['ug', 'ug', 'Uyghur', 'ئۇيغۇرچە', 1],
    ['uz', 'uz', 'Uzbek', 'Oʻzbekcha', 0],
    ['ve', 've', 'Venda', 'Tshivenḓa', 0],
    ['vec', 'vec', 'Venetian', 'Vèneto', 0],
    ['vi', 'vi', 'Vietnamese', 'Tiếng Việt', 0],
    ['war', 'war', 'Waray', 'Winaray', 0],
    ['cy', 'cy', 'Welsh', 'Cymraeg', 0],
    ['wo', 'wo', 'Wolof', 'Wolof', 0],
    ['xh', 'xh', 'Xhosa', 'isiXhosa', 0],
    ['sah', 'sah', 'Yakut', 'Саха тыла', 0],
    ['yi', 'yi', 'Yiddish', 'ייִדיש', 1, ['ji']],
    ['yo', 'yo', 'Yoruba', 'Yorùbá', 0],
    ['yua', 'yua', 'Yucatec Maya', 'Maaya tʼàan', 0],
    ['zap', 'zap', 'Zapotec', 'Diidxazá', 0],
    ['zu', 'zu', 'Zulu', 'isiZulu', 0],
  ];

  const LANGUAGES = [];
  const BY_CODE = Object.create(null);
  const ALIAS_MAP = Object.create(null);
  const RTL_SET = new Set();

  for (let i = 0; i < RAW.length; i++) {
    const row = RAW[i];
    const code = row[0];
    const gtCode = row[1];
    const en = row[2];
    const native = row[3];
    const dir = row[4] ? 'rtl' : 'ltr';
    const aliases = Array.isArray(row[5]) ? Object.freeze(row[5].slice()) : Object.freeze([]);
    const entry = Object.freeze({ code, gtCode, en, native, dir, aliases });
    LANGUAGES.push(entry);
    BY_CODE[code] = entry;
    ALIAS_MAP[code.toLowerCase()] = code;
    ALIAS_MAP[gtCode.toLowerCase()] = code;
    for (let j = 0; j < aliases.length; j++) {
      ALIAS_MAP[aliases[j].toLowerCase()] = code;
    }
    if (dir === 'rtl') RTL_SET.add(code);
  }
  Object.freeze(LANGUAGES);
  Object.freeze(BY_CODE);

  // Explicit legacy & region-to-script normalization rules
  const LEGACY_BASE = Object.freeze({
    iw: 'he',
    jw: 'jv',
    in: 'id',
    ji: 'yi',
    mo: 'ro',
    fil: 'tl',
    no: 'nb',
    tw: 'ak',
    kmr: 'ku',
    nya: 'ny',
  });

  function formatBcp47Fallback(parts) {
    return parts.map(function (seg, idx) {
      if (idx === 0) return seg.toLowerCase();
      if (seg.length === 4) return seg[0].toUpperCase() + seg.slice(1).toLowerCase();
      if (seg.length === 2 || /^\d{3}$/.test(seg)) return seg.toUpperCase();
      return seg.toLowerCase();
    }).join('-');
  }

  function canonicalizeLocale(input) {
    if (input === null || input === undefined) return '';
    const cleaned = String(input).trim().replace(/_/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (!cleaned) return '';
    const low = cleaned.toLowerCase();

    if (ALIAS_MAP[low]) return ALIAS_MAP[low];

    // Special Chinese script/region rules
    if (low === 'zh' || low.startsWith('zh-hans') || low === 'zh-cn' || low === 'zh-sg' || low === 'zh-chs') {
      return 'zh-Hans';
    }
    if (low.startsWith('zh-hant') || low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low === 'zh-cht') {
      return 'zh-Hant';
    }

    const parts = low.split('-').filter(Boolean);
    if (!parts.length) return '';

    // Rewrite legacy base tag (e.g. iw-IL -> he, jw-ID -> jv, fil-PH -> tl, no-NO -> nb)
    if (Object.prototype.hasOwnProperty.call(LEGACY_BASE, parts[0])) {
      parts[0] = LEGACY_BASE[parts[0]];
      const joined = parts.join('-');
      if (ALIAS_MAP[joined]) return ALIAS_MAP[joined];
      if (parts.length === 1) return parts[0];
      if (ALIAS_MAP[parts[0]]) return ALIAS_MAP[parts[0]];
    }

    // Try 2-part match (lang-Script or lang-Region) before falling back to formatted tag
    if (parts.length >= 2) {
      const two = parts[0] + '-' + parts[1];
      if (ALIAS_MAP[two]) return ALIAS_MAP[two];
    }

    return formatBcp47Fallback(parts);
  }

  function resolveLanguage(input) {
    const canon = canonicalizeLocale(input);
    if (!canon) return null;
    if (BY_CODE[canon]) return BY_CODE[canon];
    // Try base language (e.g. es-AR -> es, ar-AE -> ar, de-CH -> de)
    const dash = canon.indexOf('-');
    if (dash > 0) {
      const base = canon.slice(0, dash);
      if (BY_CODE[base]) return BY_CODE[base];
      const baseCanon = canonicalizeLocale(base);
      if (BY_CODE[baseCanon]) return BY_CODE[baseCanon];
    }
    return null;
  }

  function getLanguageDir(code) {
    const resolved = resolveLanguage(code);
    if (resolved) return resolved.dir;
    const canon = canonicalizeLocale(code);
    if (RTL_SET.has(canon)) return 'rtl';
    const base = canon.split('-')[0];
    if (RTL_SET.has(base)) return 'rtl';
    return 'ltr';
  }

  function searchLanguages(query, preferredCodes) {
    const prefOrder = new Map();
    if (Array.isArray(preferredCodes)) {
      for (let i = 0; i < preferredCodes.length; i++) {
        const c = canonicalizeLocale(preferredCodes[i]);
        if (c && !prefOrder.has(c)) prefOrder.set(c, i);
      }
    }
    const q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) {
      if (!prefOrder.size) return LANGUAGES.slice();
      const preferred = [];
      const rest = [];
      for (let i = 0; i < LANGUAGES.length; i++) {
        const lang = LANGUAGES[i];
        if (prefOrder.has(lang.code)) preferred.push(lang);
        else rest.push(lang);
      }
      preferred.sort((a, b) => prefOrder.get(a.code) - prefOrder.get(b.code));
      return preferred.concat(rest);
    }

    const qNorm = q.replace(/_/g, '-');
    const scored = [];
    for (let i = 0; i < LANGUAGES.length; i++) {
      const lang = LANGUAGES[i];
      const codeLow = lang.code.toLowerCase();
      const gtLow = lang.gtCode.toLowerCase();
      const enLow = lang.en.toLowerCase();
      const natLow = lang.native.toLowerCase();
      let score = 0;

      if (codeLow === qNorm || gtLow === qNorm) {
        score = 100;
      } else if (lang.aliases.some((a) => a.toLowerCase() === qNorm)) {
        score = 95;
      } else if (enLow === q || natLow === q) {
        score = 90;
      } else if (codeLow.startsWith(qNorm) || gtLow.startsWith(qNorm)) {
        score = 80;
      } else if (enLow.startsWith(q) || natLow.startsWith(q)) {
        score = 70;
      } else if (
        enLow.includes(q) ||
        natLow.includes(q) ||
        codeLow.includes(qNorm) ||
        gtLow.includes(qNorm) ||
        lang.aliases.some((a) => a.toLowerCase().includes(qNorm))
      ) {
        score = 50;
      }

      if (score > 0) {
        const prefBoost = prefOrder.has(lang.code) ? (10 - Math.min(prefOrder.get(lang.code), 9)) : 0;
        scored.push({ lang, score: score + prefBoost, idx: i });
      }
    }
    scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    return scored.map((x) => x.lang);
  }

  return {
    LANGUAGES,
    BY_CODE,
    RTL_CODES: RTL_SET,
    canonicalizeLocale,
    resolveLanguage,
    searchLanguages,
    getLanguageDir,
  };
});
