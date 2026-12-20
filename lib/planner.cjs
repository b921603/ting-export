'use strict';
/* Three-Mode AI Planner (blueprint / sparse / inbox_triage), 4 zero-AI starter templates,
 * inspiration chips & modification library, and stripExampleChannels helper.
 * UMD: Node + Browser (TingPlanner). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./protocol.cjs'),
      require('./products.cjs'),
      require('./languages.cjs'),
      require('./ai-helper.cjs')
    );
  } else {
    root.TingPlanner = factory(
      root.TingProtocol,
      root.TingProducts,
      root.TingLanguages,
      root.TingAiHelper
    );
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (P, Products, Langs, AI) {
  function mkCol(name, description, isDefault) {
    return {
      name,
      is_default: Boolean(isDefault),
      collection_type: isDefault ? 0 : 1,
      description: description || '',
      channels: [],
    };
  }

  // Compact starter definitions: [nameZh, nameEn, descZh, descEn]
  const STARTER_DEFS = {
    starter_minimal_10: {
      id: 'starter_minimal_10',
      labelZh: '極簡通用 10 夾',
      labelEn: 'Minimal Everyday (10)',
      descZh: '適合初次建立分類：收件匣＋9 個日常核心主題。',
      descEn: 'Clean starter architecture: Inbox + 9 everyday listening buckets.',
      folders: [
        ['1-1 每日新聞與國際時事', '1-1 Daily News & World', 'Include: 每日國際新聞、時事摘要、早晚間播報。Exclude: 深度專題紀錄片。Future examples: BBC Global News, NPR News Now, DW News.', 'Include: daily world news, headlines, morning/evening briefings. Exclude: long documentaries. Future examples: BBC Global News, NPR News Now, DW News.'],
        ['1-2 科技趨勢與 AI', '1-2 Tech & AI', 'Include: 人工智慧、軟體工程、數位產品與矽谷動態。Exclude: 純金融財報分析。Future examples: Hard Fork, Vergecast, Lex Fridman.', 'Include: AI, software engineering, consumer tech, product trends. Exclude: pure stock analysis. Future examples: Hard Fork, Vergecast, Lex Fridman.'],
        ['1-3 商業財經與職場', '1-3 Business & Career', 'Include: 商業案例、市場經濟、個人理財與職涯管理。Exclude: 單純新聞快訊。Future examples: Planet Money, HBR IdeaCast, Acquired.', 'Include: business cases, markets, personal finance, management. Exclude: breaking headlines. Future examples: Planet Money, HBR IdeaCast, Acquired.'],
        ['2-1 深度訪談與人物', '2-1 Deep Interviews', 'Include: 長篇人物對談、創作者訪談、跨領域思辨。Exclude: 短於 10 分鐘快評。Future examples: Tim Ferriss, Huberman Lab, Diary of a CEO.', 'Include: long-form interviews, creator stories, cross-domain conversations. Exclude: <10m clips. Future examples: Tim Ferriss, Huberman Lab, Diary of a CEO.'],
        ['2-2 科學科普與健康', '2-2 Science & Health', 'Include: 自然科學、心理學、醫學健康、冷知識科普。Exclude: 商業行銷內容。Future examples: Science Vs, Radiolab, Hidden Brain.', 'Include: natural science, psychology, health, explainers. Exclude: business marketing. Future examples: Science Vs, Radiolab, Hidden Brain.'],
        ['2-3 歷史人文與社會', '2-3 History & Society', 'Include: 歷史故事、社會觀察、哲學與文化評論。Exclude: 即時政治新聞。Future examples: Throughline, 99% Invisible, Freakonomics.', 'Include: history, culture, philosophy, social essays. Exclude: breaking politics. Future examples: Throughline, 99% Invisible, Freakonomics.'],
        ['3-1 語言學習與精聽', '3-1 Language & Intensive Study', 'Include: 分級聽力課、慢速新聞、詞彙與發音解析。Exclude: 母語高速閒聊。Future examples: 6 Minute English, Coffee Break, Easy German.', 'Include: graded listening, slow news, vocabulary & pronunciation drills. Exclude: fast native banter. Future examples: 6 Minute English, Coffee Break, Easy German.'],
        ['3-2 故事劇集與有聲書', '3-2 Stories & Audiobooks', 'Include: 敘事型播客、短篇小說、廣播劇、有聲書節選。Exclude: 訪談節目。Future examples: This American Life, The Moth, Sherlock Holmes.', 'Include: narrative podcasts, short fiction, audio drama, audiobooks. Exclude: chat shows. Future examples: This American Life, The Moth, Sherlock Holmes.'],
        ['3-3 輕鬆閒聊與生活', '3-3 Lifestyle & Relax', 'Include: 生活風格、旅行美食、影視音樂、幽默脫口秀。Exclude: 嚴肅考試教材。Future examples: Conan Needs a Friend, SmartLess, Travel.', 'Include: lifestyle, travel, food, film, comedy chat. Exclude: exam drills. Future examples: Conan Needs a Friend, SmartLess, Travel.'],
      ],
    },
    starter_exam_14: {
      id: 'starter_exam_14',
      labelZh: '檢定備考 14 夾',
      labelEn: 'Exam & Study Prep (14)',
      descZh: '針對 IELTS / TOEFL / DELE / DELF / Goethe 系統聽力訓練設計。',
      descEn: 'Structured for IELTS / TOEFL / DELE / DELF / Goethe exam listening drills.',
      folders: [
        ['0-1 每日精聽與聽寫', '0-1 Daily Intensive & Dictation', 'Include: 3–8 分鐘適合逐句精聽與聽寫的高品質短素材。Exclude: 超過 30 分鐘泛聽。Future examples: BBC 6 Minute, VOA Special, RFI Journal facile.', 'Include: 3–8 min audio ideal for dictation and intensive listening. Exclude: >30m casual chat. Future examples: BBC 6 Minute, VOA Special, RFI Journal facile.'],
        ['0-2 跟讀模仿（Shadowing）', '0-2 Shadowing & Pronunciation', 'Include: 發音清晰、語速穩定、帶逐字稿適合跟讀的節目。Exclude: 多人插話雜音節目。Future examples: Rachel\'s English, Luke\'s English, Easy Languages.', 'Include: clear articulation, steady pace, transcript-friendly shadowing audio. Exclude: noisy panels. Future examples: Rachel\'s English, Luke\'s English, Easy Languages.'],
        ['1-1 真題與模擬聽力', '1-1 Official & Mock Tests', 'Include: 各類檢定真題音檔、模擬題組、官方示範題。Exclude: 非考試日常播客。Future examples: Cambridge IELTS, TOEFL TPO, DELE/DELF/Goethe.', 'Include: official exam audio, mock tests, practice sections. Exclude: general podcasts. Future examples: Cambridge IELTS, TOEFL TPO, DELE/DELF/Goethe.'],
        ['1-2 校園與生活對話', '1-2 Campus & Everyday Dialogues', 'Include: 租屋、圖書館、選課、旅遊與日常事務雙人對話。Exclude: 學術長講座。Future examples: IELTS Section 1-2, Campus Dialogues.', 'Include: housing, library, registration, travel dialogues. Exclude: academic lectures. Future examples: IELTS Section 1-2, Campus Dialogues.'],
        ['1-3 學術講座與課堂', '1-3 Academic Lectures', 'Include: 大學公開課、科普演講、學術專題解析（對應考題後半段）。Exclude: 輕鬆閒聊。Future examples: TED Talks, Yale Open Courses, IELTS Section 4.', 'Include: university lectures, TED talks, academic seminars. Exclude: casual banter. Future examples: TED Talks, Yale Open Courses, IELTS Section 4.'],
        ['2-1 常速國際新聞', '2-1 Standard Speed News', 'Include: 每日標準語速新聞播報，訓練抓主旨與轉折詞。Exclude: 慢速教學版。Future examples: BBC World Service, NPR Up First, France Info, Tagesschau.', 'Include: native-speed news briefings to train gist & signposting. Exclude: slow learner editions. Future examples: BBC World Service, NPR Up First, France Info, Tagesschau.'],
        ['2-2 深度評論與社論', '2-2 Essays & Commentary', 'Include: 雜誌評論、觀點專欄、辯論型節目（強化寫作／口說論點）。Exclude: 純娛樂八卦。Future examples: The Economist, The Daily, El País, Deutschlandfunk.', 'Include: magazine audio essays, op-eds, debates for writing/speaking ideas. Exclude: celebrity gossip. Future examples: The Economist, The Daily, El País, Deutschlandfunk.'],
        ['3-1 環境科學與地理', '3-1 Environment & Science', 'Include: 氣候變遷、生態、天文、生物等高頻考題領域。Exclude: 金融市場。Future examples: Nature Podcast, Science Friday, Quirks & Quarks.', 'Include: climate, ecology, biology, astronomy high-frequency exam topics. Exclude: finance. Future examples: Nature Podcast, Science Friday, Quirks & Quarks.'],
        ['3-2 社會心理與教育', '3-2 Psychology & Education', 'Include: 行為心理、學習方法、城市規劃與社會研究。Exclude: 純醫療臨床。Future examples: Hidden Brain, Freakonomics, Speaking of Psychology.', 'Include: behavioral psychology, education, urban studies. Exclude: clinical medicine. Future examples: Hidden Brain, Freakonomics, Speaking of Psychology.'],
        ['3-3 經濟商業與科技', '3-3 Economy & Technology', 'Include: 產業變革、消費行為、人工智慧與職場趨勢。Exclude: 股票報牌。Future examples: Planet Money, WSJ Tech News Briefing, Marketplace.', 'Include: industry shifts, consumer behavior, AI & workplace trends. Exclude: stock tips. Future examples: Planet Money, WSJ Tech News Briefing, Marketplace.'],
        ['3-4 歷史藝術與文化', '3-4 History, Arts & Culture', 'Include: 歷史事件、建築、博物館、文學與文化比較。Exclude: 即時新聞。Future examples: In Our Time, 99% Invisible, History Extra.', 'Include: history, architecture, arts, literature, cultural comparisons. Exclude: breaking news. Future examples: In Our Time, 99% Invisible, History Extra.'],
        ['4-1 核心詞彙與慣用語', '4-1 Vocabulary & Idioms', 'Include: 主題詞彙精講、同義替換、片語與語境例句。Exclude: 整本有聲書。Future examples: All Ears English, English We Speak, Español Automático.', 'Include: topic vocabulary, paraphrasing, idioms in context. Exclude: full audiobooks. Future examples: All Ears English, English We Speak, Español Automático.'],
        ['4-2 通勤泛聽與磨耳朵', '4-2 Commute Extensive Listening', 'Include: 輕鬆不費力、適合通勤與運動背景播放的沉浸節目。Exclude: 需盯文本的精聽課。Future examples: Stuff You Should Know, This American Life.', 'Include: engaging extensive audio for commute/workout immersion. Exclude: textbook drills. Future examples: Stuff You Should Know, This American Life.'],
      ],
    },
    starter_biz_tech_18: {
      id: 'starter_biz_tech_18',
      labelZh: '商務科技 18 夾',
      labelEn: 'Business & Tech Pro (18)',
      descZh: '面向產品／工程／創業／投資與跨國職場聽眾。',
      descEn: 'Built for engineering, product, startup, finance, and global leadership.',
      folders: [
        ['1-1 每日全球政經快訊', '1-1 Global Macro Briefings', 'Include: 10–20 分鐘每日全球政經與市場頭條。Exclude: 超過 1 小時長訪談。Future examples: FT News Briefing, WSJ What\'s News, Bloomberg Daybreak.', 'Include: 10–20m daily macro & market briefings. Exclude: >1h interviews. Future examples: FT News Briefing, WSJ What\'s News, Bloomberg Daybreak.'],
        ['1-2 總體經濟與地緣政治', '1-2 Macroeconomics & Geopolitics', 'Include: 央行政策、供應鏈、國際貿易、地緣趨勢分析。Exclude: 單一公司產品評測。Future examples: Odd Lots, Economist Money Talks, Geopolitics.', 'Include: central banks, supply chains, trade, geopolitics. Exclude: gadget reviews. Future examples: Odd Lots, Economist Money Talks, Geopolitics.'],
        ['1-3 股市投資與財富管理', '1-3 Investing & Capital Markets', 'Include: 價值投資、基金配置、財報拆解與市場週期。Exclude: 幣圈短線喊單。Future examples: Invest Like the Best, Animal Spirits, Rational Reminder.', 'Include: value investing, portfolio allocation, earnings analysis. Exclude: hype trading. Future examples: Invest Like the Best, Animal Spirits, Rational Reminder.'],
        ['2-1 AI 前沿與模型研究', '2-1 AI Frontier & Research', 'Include: 大語言模型、多模態研究、AI 產業鏈與技術訪談。Exclude: 泛消費電子開箱。Future examples: Latent Space, Dwarkesh, Practical AI, No Priors.', 'Include: LLMs, multimodal research, AI infra & deep interviews. Exclude: consumer unboxing. Future examples: Latent Space, Dwarkesh, Practical AI, No Priors.'],
        ['2-2 軟體工程與系統架構', '2-2 Software & Architecture', 'Include: 分散式系統、開發者工具、資安、雲端與程式設計實務。Exclude: 純商業融資新聞。Future examples: Software Engineering Daily, Changelog, Syntax.', 'Include: distributed systems, dev tools, security, cloud architecture. Exclude: VC funding news. Future examples: Software Engineering Daily, Changelog, Syntax.'],
        ['2-3 科技產業與巨頭動態', '2-3 Big Tech & Industry', 'Include: 科技巨頭策略、晶片半導體、監管與平台競爭。Exclude: 程式語法教學。Future examples: Stratechery, Hard Fork, Big Technology, All-In.', 'Include: platform strategy, semiconductors, regulation, big tech analysis. Exclude: coding syntax. Future examples: Stratechery, Hard Fork, Big Technology, All-In.'],
        ['3-1 產品設計與用戶增長', '3-1 Product & Growth', 'Include: PM 方法論、UX 研究、定價策略、PLG 與留存分析。Exclude: 純硬體評測。Future examples: Lenny\'s Podcast, Masters of Scale, Design Matters.', 'Include: PM frameworks, UX research, pricing, PLG & retention. Exclude: hardware reviews. Future examples: Lenny\'s Podcast, Masters of Scale, Design Matters.'],
        ['3-2 創業故事與創投視角', '3-2 Startups & Venture Capital', 'Include: 創辦人復盤、商業模式拆解、募資與早期成長。Exclude: 職場求職履歷課。Future examples: Acquired, How I Built This, Y Combinator, 20VC.', 'Include: founder breakdowns, business models, fundraising & early growth. Exclude: resume tips. Future examples: Acquired, How I Built This, Y Combinator, 20VC.'],
        ['3-3 行銷品牌與商業策略', '3-3 Marketing & Strategy', 'Include: 品牌定位、內容增長、B2B 銷售與競爭戰略。Exclude: 基礎文法課。Future examples: Marketing Over Coffee, Business Breakdowns.', 'Include: brand positioning, content growth, B2B sales, competitive strategy. Exclude: grammar. Future examples: Marketing Over Coffee, Business Breakdowns.'],
        ['4-1 領導力與組織管理', '4-1 Leadership & Management', 'Include: 團隊管理、跨部門溝通、決策框架與企業文化。Exclude: 個人時間管理雜談。Future examples: HBR IdeaCast, Coaching for Leaders, Manager Tools.', 'Include: team leadership, cross-functional communication, decision frameworks. Exclude: casual vlogs. Future examples: HBR IdeaCast, Coaching for Leaders, Manager Tools.'],
        ['4-2 商務溝通訊與談判', '4-2 Business Communication', 'Include: 跨國會議、簡報表達、談判技巧與高階職場溝通。Exclude: 初級日常問候。Future examples: Business English Pod, Think Fast Talk Smart.', 'Include: global meetings, executive presentations, negotiation skills. Exclude: beginner greetings. Future examples: Business English Pod, Think Fast Talk Smart.'],
        ['4-3 個人效率與心智模型', '4-3 Productivity & Mental Models', 'Include: 深度工作、決策偏誤、認知科學與知識管理。Exclude: 娛樂八卦。Future examples: Knowledge Project, Deep Questions, Hidden Brain.', 'Include: deep work, cognitive biases, systems thinking, PKM. Exclude: gossip. Future examples: Knowledge Project, Deep Questions, Hidden Brain.'],
        ['5-1 能源氣候與硬科技', '5-1 Energy, Climate & Deep Tech', 'Include: 新能源、生技醫療、太空航太與先進製造。Exclude: 純 SaaS。Future examples: Catalyst, a16z Bio, Hard Tech.', 'Include: clean energy, biotech, aerospace, advanced manufacturing. Exclude: pure SaaS. Future examples: Catalyst, a16z Bio, Hard Tech.'],
        ['5-2 科學與健康優化', '5-2 Science & Healthspan', 'Include: 睡眠、運動生理、專注力與循證健康科普。Exclude: 商業財報。Future examples: Huberman Lab, The Drive, Science Vs.', 'Include: sleep, exercise physiology, focus, evidence-based health. Exclude: earnings. Future examples: Huberman Lab, The Drive, Science Vs.'],
        ['5-3 歷史商業案例與人物', '5-3 Business History & Biographies', 'Include: 企業興衰史、傳奇人物傳記與長週期視角。Exclude: 當日快訊。Future examples: Founders Podcast, Business Wars, Acquired.', 'Include: corporate history, founder biographies, long-cycle lessons. Exclude: daily tickers. Future examples: Founders Podcast, Business Wars, Acquired.'],
        ['6-1 深度長訪談（>45 分）', '6-1 Long-Form Deep Dives (>45m)', 'Include: 週末或長途飛行專用高密度深度長訪談。Exclude: 10 分鐘短評。Future examples: Lex Fridman, Conversations with Tyler.', 'Include: weekend/flight high-density long interviews. Exclude: 10m recaps. Future examples: Lex Fridman, Conversations with Tyler.'],
        ['6-2 文化視野與下班放鬆', '6-2 Culture & Unwind', 'Include: 影視、設計、旅遊、幽默敘事，讓大腦切換放鬆。Exclude: 嚴肅財報與簡報課。Future examples: 99% Invisible, Freakonomics, Conan.', 'Include: design, film, travel, narrative storytelling to recharge. Exclude: corporate training. Future examples: 99% Invisible, Freakonomics, Conan.'],
      ],
    },
    starter_knowledge_36: {
      id: 'starter_knowledge_36',
      labelZh: '知識百科 36 夾',
      labelEn: 'Full Knowledge Library (36)',
      descZh: '完整編號知識體系（0-1 至 7-5），適合重度播客與百頻收藏玩家。',
      descEn: 'Comprehensive numbered taxonomy (0-1 to 7-5) for power listeners with 100+ shows.',
      folders: [
        ['0-1 每日精聽核心', '0-1 Daily Core Intensive', 'Include: 每日必聽高品質短篇與精聽重點。Exclude: 閒聊雜談。Future examples: 6 Minute English, NPR News Now.', 'Include: high-value daily intensive audio. Exclude: casual banter. Future examples: 6 Minute English, NPR News Now.'],
        ['0-2 慢速與分級過渡', '0-2 Graded & Slow Audio', 'Include: A2–B2 分級新聞、慢速說書與清晰發音節目。Exclude: 高速脫口秀。Future examples: VOA Learning, News in Slow.', 'Include: A2–B2 graded news and slow clear speech. Exclude: fast comedy. Future examples: VOA Learning, News in Slow.'],
        ['0-3 跟讀發音與口語', '0-3 Shadowing & Speaking', 'Include: 連音、語調、地道口語與跟讀訓練。Exclude: 長篇紀錄片。Future examples: All Ears English, Easy Languages.', 'Include: pronunciation, intonation, natural speaking & shadowing. Exclude: documentaries. Future examples: All Ears English, Easy Languages.'],
        ['0-4 檢定與學術應試', '0-4 Exam & Academic Prep', 'Include: 檢定真題、校園對話與學術演講訓練。Exclude: 娛樂節目。Future examples: IELTS/TOEFL/DELE/DELF prep.', 'Include: exam practice, campus dialogues, academic prep. Exclude: entertainment. Future examples: IELTS/TOEFL/DELE/DELF prep.'],
        ['0-5 詞彙句型與文法', '0-5 Vocabulary & Grammar', 'Include: 詞源、慣用語、同義表達與語境文法。Exclude: 完整小說。Future examples: Grammar Girl, The English We Speak.', 'Include: etymology, idioms, expressions, grammar in context. Exclude: full novels. Future examples: Grammar Girl, The English We Speak.'],
        ['1-1 全球頭條快訊', '1-1 Global Headlines', 'Include: 5–15 分鐘國際每日新聞速報。Exclude: 深度長專題。Future examples: BBC Global News, Reuters World News.', 'Include: 5–15m international news roundups. Exclude: long features. Future examples: BBC Global News, Reuters World News.'],
        ['1-2 深度新聞特寫', '1-2 In-Depth News Features', 'Include: 單一重大事件 25–45 分鐘背景拆解。Exclude: 5 分鐘簡報。Future examples: The Daily, Today Explained, Post Reports.', 'Include: 25–45m single-topic news deep dives. Exclude: 5m bulletins. Future examples: The Daily, Today Explained, Post Reports.'],
        ['1-3 國際關係與地緣政治', '1-3 Geopolitics & Diplomacy', 'Include: 外交政策、區域局勢、國際法與國防分析。Exclude: 地方生活新聞。Future examples: Economist Intelligence, CSIS, Foreign Affairs.', 'Include: foreign policy, regional dynamics, diplomacy. Exclude: local lifestyle news. Future examples: Economist Intelligence, CSIS, Foreign Affairs.'],
        ['1-4 調查報導與紀實', '1-4 Investigative Journalism', 'Include: 長期追蹤調查、揭秘報導與非虛構系列。Exclude: 虛構故事。Future examples: Serial, Slow Burn, Reveal.', 'Include: long-form investigative series and non-fiction reporting. Exclude: fiction. Future examples: Serial, Slow Burn, Reveal.'],
        ['1-5 公共政策與法律', '1-5 Public Policy & Law', 'Include: 司法判例、公共治理、選舉制度與社會政策。Exclude: 娛樂評論。Future examples: Strict Scrutiny, Lawfare, Policy podcasts.', 'Include: legal analysis, governance, elections, public policy. Exclude: entertainment. Future examples: Strict Scrutiny, Lawfare, Policy podcasts.'],
        ['2-1 AI 與機器學習', '2-1 AI & Machine Learning', 'Include: LLM、AI 論文解讀、AI 應用與前沿訪談。Exclude: 一般手機開箱。Future examples: Latent Space, Practical AI, Lex Fridman.', 'Include: LLMs, AI papers, engineering & frontier interviews. Exclude: phone unboxings. Future examples: Latent Space, Practical AI, Lex Fridman.'],
        ['2-2 軟體開發與架構', '2-2 Software Engineering', 'Include: 程式設計、系統架構、開源生態與 DevOps。Exclude: 財經新聞。Future examples: Changelog, SE Daily, Syntax.', 'Include: coding, architecture, open source, DevOps. Exclude: finance news. Future examples: Changelog, SE Daily, Syntax.'],
        ['2-3 科技巨頭與數位趨勢', '2-3 Big Tech & Digital Trends', 'Include: 科技公司策略、消費電子、隱私與網路文化。Exclude: 基礎程式課。Future examples: Hard Fork, Vergecast, Decoder.', 'Include: big tech strategy, consumer tech, internet culture. Exclude: beginner coding. Future examples: Hard Fork, Vergecast, Decoder.'],
        ['2-4 網路安全與隱私', '2-4 Cybersecurity & Privacy', 'Include: 資安事件復盤、密碼學、攻防故事與數位隱私。Exclude: 純商業行銷。Future examples: Darknet Diaries, Risky Business.', 'Include: security incidents, cryptography, privacy stories. Exclude: marketing. Future examples: Darknet Diaries, Risky Business.'],
        ['2-5 硬科技與製造能源', '2-5 Deep Tech & Energy', 'Include: 半導體、航太、機器人、潔淨能源與硬體創新。Exclude: 純內容媒體。Future examples: Catalyst, Acquired Semi, Hard Tech.', 'Include: chips, aerospace, robotics, clean energy. Exclude: media gossip. Future examples: Catalyst, Acquired Semi, Hard Tech.'],
        ['3-1 總體經濟與貨幣', '3-1 Macroeconomics & Money', 'Include: 通膨、利率、經濟史與經濟學原理。Exclude: 個股推薦。Future examples: Planet Money, Odd Lots, Economics Explained.', 'Include: inflation, rates, economic history & principles. Exclude: stock tips. Future examples: Planet Money, Odd Lots, Economics Explained.'],
        ['3-2 投資理財與市場', '3-2 Investing & Markets', 'Include: 資產配置、財報分析、量化與個人理財。Exclude: 情緒化短線雜訊。Future examples: Invest Like the Best, Rational Reminder.', 'Include: asset allocation, earnings, personal finance. Exclude: hype noise. Future examples: Invest Like the Best, Rational Reminder.'],
        ['3-3 商業案例與創業', '3-3 Business & Startups', 'Include: 公司發展史、商業模式、創辦人訪談與創投。Exclude: 求職技巧。Future examples: Acquired, How I Built This, Business Wars.', 'Include: company histories, business models, founders & VC. Exclude: job hunting. Future examples: Acquired, How I Built This, Business Wars.'],
        ['3-4 產品設計與行銷', '3-4 Product, UX & Marketing', 'Include: 產品管理、設計思維、品牌增長與定價。Exclude: 伺服器運維。Future examples: Lenny\'s Podcast, 99% Invisible.', 'Include: product management, UX, brand growth & pricing. Exclude: server ops. Future examples: Lenny\'s Podcast, 99% Invisible.'],
        ['3-5 管理職場與談判', '3-5 Leadership & Career', 'Include: 組織管理、商務溝通、談判與職涯成長。Exclude: 初級日常對話。Future examples: HBR IdeaCast, Think Fast Talk Smart.', 'Include: management, executive communication, negotiation & career. Exclude: beginner chat. Future examples: HBR IdeaCast, Think Fast Talk Smart.'],
        ['4-1 物理天文與宇宙', '4-1 Physics & Space', 'Include: 宇宙學、量子物理、太空探索與基礎科學。Exclude: 星座占星。Future examples: StarTalk, Mindscape, Quanta.', 'Include: cosmology, physics, space exploration. Exclude: astrology. Future examples: StarTalk, Mindscape, Quanta.'],
        ['4-2 生命科學與自然生態', '4-2 Biology & Nature', 'Include: 生物演化、生態保育、氣候與地球科學。Exclude: 商業生技股評。Future examples: Nature Podcast, Ologies, Science Vs.', 'Include: evolution, ecology, climate & earth science. Exclude: biotech stocks. Future examples: Nature Podcast, Ologies, Science Vs.'],
        ['4-3 醫學健康與腦神經', '4-3 Medicine & Neuroscience', 'Include: 睡眠、營養、運動科學、腦神經與預防醫學。Exclude: 無根據偏方。Future examples: Huberman Lab, The Drive, Sawbones.', 'Include: sleep, nutrition, exercise science, neuroscience. Exclude: pseudoscience. Future examples: Huberman Lab, The Drive, Sawbones.'],
        ['4-4 心理學與認知思維', '4-4 Psychology & Cognition', 'Include: 社會心理、行為經濟、決策偏誤與情緒覺察。Exclude: 宗教講道。Future examples: Hidden Brain, Freakonomics, Happiness Lab.', 'Include: social psychology, behavioral economics, mental models. Exclude: sermons. Future examples: Hidden Brain, Freakonomics, Happiness Lab.'],
        ['4-5 跨界科普與冷知識', '4-5 General Science & Curiosity', 'Include: 萬事萬物運作原理、跨領域趣味探索。Exclude: 嚴肅學術論文。Future examples: Radiolab, Stuff You Should Know, No Such Thing.', 'Include: how things work, interdisciplinary curiosity. Exclude: dense papers. Future examples: Radiolab, Stuff You Should Know, No Such Thing.'],
        ['5-1 世界歷史與文明', '5-1 World History', 'Include: 古代文明、近現代史、戰爭與歷史轉折點。Exclude: 即時新聞。Future examples: Hardcore History, The Rest Is History, Throughline.', 'Include: ancient & modern history, civilizations, turning points. Exclude: breaking news. Future examples: Hardcore History, The Rest Is History, Throughline.'],
        ['5-2 哲學思想與宗教', '5-2 Philosophy & Ideas', 'Include: 哲學流派、倫理思辨、古典思想與人文講座。Exclude: 商業雞湯。Future examples: Philosophize This, In Our Time, Partially Examined.', 'Include: philosophy, ethics, history of ideas. Exclude: business cliches. Future examples: Philosophize This, In Our Time, Partially Examined.'],
        ['5-3 建築設計與藝術', '5-3 Design, Architecture & Art', 'Include: 城市空間、工業設計、美術史與音樂賞析。Exclude: 軟體程式碼。Future examples: 99% Invisible, Song Exploder, Art Curious.', 'Include: urbanism, design, art history, music breakdown. Exclude: coding. Future examples: 99% Invisible, Song Exploder, Art Curious.'],
        ['5-4 文學書評與寫作', '5-4 Literature & Books', 'Include: 作家訪談、經典導讀、書評與非虛構寫作。Exclude: 語法測驗。Future examples: New Yorker Fiction, NYT Book Review.', 'Include: author interviews, literary analysis, book reviews. Exclude: grammar quizzes. Future examples: New Yorker Fiction, NYT Book Review.'],
        ['5-5 社會觀察與文化', '5-5 Society & Culture', 'Include: 世代現象、媒體文化、人類學與跨文化比較。Exclude: 純科技硬體。Future examples: This American Life, Culture Study, Rough Translation.', 'Include: generational trends, media, anthropology, cross-cultural stories. Exclude: hardware. Future examples: This American Life, Culture Study, Rough Translation.'],
        ['6-1 深度人物訪談', '6-1 Long-Form Interviews', 'Include: 跨界思想家、藝術家與科學家深度對談。Exclude: 短新聞。Future examples: Tim Ferriss, Ezra Klein, Conversations with Tyler.', 'Include: deep interviews with thinkers, artists, scientists. Exclude: news clips. Future examples: Tim Ferriss, Ezra Klein, Conversations with Tyler.'],
        ['6-2 敘事紀實與人生故事', '6-2 Narrative & True Stories', 'Include: 真實人物故事、口述歷史與高製作水準敘事。Exclude: 訪談聊天。Future examples: The Moth, Snap Judgment, Heavyweight.', 'Include: true personal stories, crafted audio essays. Exclude: unedited chat. Future examples: The Moth, Snap Judgment, Heavyweight.'],
        ['6-3 有聲書與廣播劇', '6-3 Audiobooks & Fiction', 'Include: 完整有聲書、短篇小說、懸疑或科幻廣播劇。Exclude: 新聞評論。Future examples: LeVar Burton Reads, Welcome to Night Vale.', 'Include: audiobooks, short fiction, sci-fi & mystery audio drama. Exclude: news. Future examples: LeVar Burton Reads, Welcome to Night Vale.'],
        ['7-1 影視音樂與流行文化', '7-1 Film, Music & Pop Culture', 'Include: 電影影評、劇集解析、音樂與藝文娛樂。Exclude: 財經新聞。Future examples: Pop Culture Happy Hour, The Big Picture.', 'Include: film/TV criticism, music, pop culture. Exclude: finance. Future examples: Pop Culture Happy Hour, The Big Picture.'],
        ['7-2 旅行美食與生活風格', '7-2 Travel, Food & Lifestyle', 'Include: 旅遊見聞、飲食文化、居家生活與幽默閒聊。Exclude: 考試真題。Future examples: Gastropod, Amateur Traveler, SmartLess.', 'Include: travel, food history, everyday lifestyle & comedy. Exclude: exams. Future examples: Gastropod, Amateur Traveler, SmartLess.'],
      ],
    },
  };

  const INSPIRATION_CHIPS = Object.freeze([
    { id: 'commute', labelZh: '🚇 通勤短篇 (<15m)', labelEn: 'Commute (<15m)', textZh: '請區分「15 分鐘以內通勤短篇」與「30 分鐘以上深度長篇」收藏夾。', textEn: 'Separate short commute folders (<15 min) from deep-dive folders (>30 min).' },
    { id: 'shadowing', labelZh: '🎙 跟讀／精聽專區', labelEn: 'Shadowing & Dictation', textZh: '請獨立設立「每日精聽／跟讀（Shadowing）」與「詞彙句型」收藏夾。', textEn: 'Include dedicated folders for daily shadowing/dictation and vocabulary drills.' },
    { id: 'exam', labelZh: '📝 檢定考試導向', labelEn: 'Exam Focused', textZh: '依檢定高頻題材（校園對話、學術講座、環境科學、社會心理）拆夾。', textEn: 'Organize around exam topics (campus dialogues, academic lectures, science, society).' },
    { id: 'bilingual_desc', labelZh: '🌐 雙語夾名／簡介', labelEn: 'Bilingual Notes', textZh: '收藏夾名稱使用目標輸出語言，簡介中附上簡潔的 Include / Exclude 判斷標準。', textEn: 'Keep folder names crisp and include clear Include / Exclude rules inside each description.' },
    { id: 'ai_tech', labelZh: '🤖 AI 與科技深度', labelEn: 'AI & Tech Heavy', textZh: '細分 AI 模型研究、軟體工程、產品設計與科技商業趨勢。', textEn: 'Expand tech into AI research, software engineering, product design, and industry strategy.' },
    { id: 'unwind', labelZh: '🎧 下班放鬆敘事', labelEn: 'Relax & Fiction', textZh: '保留 2–3 個輕鬆敘事、有聲書或幽默對談夾，避免全部太嚴肅。', textEn: 'Reserve 2–3 relaxing narrative, audiobook, or comedy folders for downtime.' },
  ]);

  const MODIFICATION_IDEAS = Object.freeze([
    { id: 'split_len', titleZh: '依時長拆夾', titleEn: 'Split by Episode Length', promptZh: '請把「新聞與訪談」依節目長度拆成「速聽 (<15m)」與「深度長篇 (>40m)」。', promptEn: 'Split news & interviews into Quick (<15m) vs Long-form (>40m) folders.' },
    { id: 'max_depth', titleZh: '控制夾數上限', titleEn: 'Cap Total Folders', promptZh: '請將總收藏夾數精簡至 12–16 個以內，避免過多空夾難以維護。', promptEn: 'Keep total collections between 12 and 16 to avoid maintenance overhead.' },
    { id: 'multi_tag', titleZh: '強化跨夾規則', titleEn: 'Multi-Folder Cross-Tagging', promptZh: '在各夾 description 中明確寫出哪些跨領域節目適合同時放入兩個收藏夾。', promptEn: 'Explicitly note in folder descriptions when cross-domain shows belong in 2 folders.' },
    { id: 'difficulty_tier', titleZh: '加入難度分層', titleEn: 'Add Difficulty Tiers', promptZh: '在語言學習類收藏夾加入 CEFR 難度分級（A2-B1 / B2 / C1+）。', promptEn: 'Add CEFR difficulty tiers (A2-B1 / B2 / C1+) to language learning folders.' },
    { id: 'exclude_strict', titleZh: '強化 Exclude 邊界', titleEn: 'Strict Exclude Boundaries', promptZh: '每個收藏夾的 description 必須包含明確的 Exclude 規則，避免鄰近分類重疊。', promptEn: 'Every folder description must define strict Exclude boundaries to prevent overlap.' },
  ]);

  function listStarterTemplates() {
    return Object.keys(STARTER_DEFS).map((id) => {
      const def = STARTER_DEFS[id];
      return {
        id: def.id,
        count: def.folders.length + 1, // including default inbox
        labelZh: def.labelZh,
        labelEn: def.labelEn,
        descZh: def.descZh,
        descEn: def.descEn,
      };
    });
  }

  function getStarterTemplate(templateId, options) {
    const opts = options || {};
    const def = STARTER_DEFS[templateId];
    if (!def) return null;
    const prod = (Products && Products.resolveProduct(opts.lang || 'en')) || (Products && Products.PRODUCTS.en) || { id: 'en', label: '英語聽力' };
    const uiLocale = Langs ? Langs.canonicalizeLocale(opts.uiLocale || 'zh-Hant') : String(opts.uiLocale || 'zh-Hant');
    const useZh = uiLocale === 'zh-Hant' || uiLocale === 'zh-Hans';

    const collections = [
      mkCol('默认收藏夹', useZh ? '新訂閱暫存收件匣（定期分流至各主題夾）' : 'Default Inbox for newly subscribed shows (triage regularly).', true),
    ];
    for (const row of def.folders) {
      collections.push(mkCol(useZh ? row[0] : row[1], useZh ? row[2] : row[3], false));
    }
    return {
      schema: P.SCHEMA_V2,
      lang: prod.id,
      label: prod.label,
      collections,
    };
  }

  function resolveOutputLanguage(rawLang) {
    const found = Langs && Langs.resolveLanguage(rawLang || 'en');
    if (found) return found;
    return { code: 'en', gtCode: 'en', en: 'English', native: 'English', dir: 'ltr' };
  }

  function normalizePrefs(prefs) {
    const p = prefs || {};
    const prod = (Products && Products.resolveProduct(p.targetProduct || p.lang || 'en')) || (Products && Products.PRODUCTS.en) || { id: 'en', label: 'English Listening' };
    const outLang = resolveOutputLanguage(p.outputLanguage || p.uiLocale || 'zh-Hant');
    const folderCount = Number(p.folderCount) >= 3 && Number(p.folderCount) <= 80 ? Math.round(Number(p.folderCount)) : 14;
    const namingStyleMap = {
      numbered: 'Numbered hierarchy (e.g. "1-1 Topic", "1-2 Subtopic")',
      emoji: 'Emoji + clear topic name (e.g. "📰 World News")',
      clean: 'Clean plain topic names without prefixes',
      bilingual: 'Bilingual names (target listening language + output language)',
    };
    return {
      prod,
      outLang,
      folderCount,
      level: P.normalizeTitle(p.level || 'B1-B2'),
      goals: P.normalizeExcerpt(p.goals || 'Daily listening immersion, comprehension growth'),
      interests: P.normalizeExcerpt(p.interests || 'World news, technology, business, science, culture'),
      namingStyleKey: p.namingStyle || 'numbered',
      namingStyleDesc: namingStyleMap[p.namingStyle] || namingStyleMap.numbered,
      extraNotes: P.normalizeExcerpt(p.extraNotes || ''),
    };
  }

  /* Mode 1: Cold-Start Blueprint (0 subscriptions / no-login) */
  function buildBlueprintPrompt(prefs) {
    const cfg = normalizePrefs(prefs);
    const outLangDisplay = `${cfg.outLang.en} (${cfg.outLang.native}, BCP-47: ${cfg.outLang.code})`;
    const prompt = [
      'You are an expert personal audio/podcast curator and information architect.',
      `Design a clean, future-proof listening collection blueprint for a **${cfg.prod.id}** listening account starting from **0 subscriptions**.`,
      '',
      '### User Profile & Preferences',
      `- Target Listening Product: \`${cfg.prod.id}\``,
      `- Output Language for Folder Names & Descriptions ({{OUTPUT_LANGUAGE}}): **${outLangDisplay}**`,
      `- Target Folder Count: ~${cfg.folderCount} custom folders (plus 1 empty default Inbox)`,
      `- Current Listening Level: ${cfg.level}`,
      `- Primary Goals: ${cfg.goals}`,
      `- Interests & Domains: ${cfg.interests}`,
      `- Folder Naming Style: ${cfg.namingStyleDesc}`,
      cfg.extraNotes ? `- Extra Constraints: ${cfg.extraNotes}` : '',
      '',
      '### Strict Output Rules',
      `1. Write ALL folder \`name\` and \`description\` fields in **${outLangDisplay}**.`,
      '2. Inside EVERY custom folder\'s `description` (MUST be <= 450 UTF-16 characters; hard ceiling 512), clearly include:',
      '   - `Include:` what belongs here',
      '   - `Exclude:` clear boundary vs neighboring folders',
      '   - `Future examples:` 2–4 real show/podcast names to search for later',
      '3. Because this account has 0 subscriptions, EVERY collection MUST set `"channels": []`. **NEVER invent or fabricate fake channel UUIDs inside the JSON!**',
      '4. Include the default Inbox first: `{ "name": "默认收藏夹", "is_default": true, "channels": [] }`.',
      '5. Keep all folder names unique and <= 180 UTF-16 characters.',
      '6. Return ONE valid ```json code block matching Protocol v2 (`schema: "ting-tree/v2"`), followed **OUTSIDE the JSON block** by a curated list of real podcast/channel search keywords grouped by folder so the user can subscribe inside their app.',
      '',
      '### Required JSON Format',
      '```json',
      '{',
      '  "schema": "ting-tree/v2",',
      `  "lang": "${cfg.prod.id}",`,
      '  "collections": [',
      '    { "name": "默认收藏夹", "is_default": true, "description": "Default inbox for new subscriptions", "channels": [] },',
      '    { "name": "1-1 Example Folder", "description": "Include: ... Exclude: ... Future examples: Show A, Show B", "channels": [] }',
      '  ]',
      '}',
      '```',
    ].filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');

    return {
      mode: 'blueprint',
      prompt,
      outputLanguage: cfg.outLang,
      targetProduct: cfg.prod.id,
      charCount: prompt.length,
    };
  }

  /* Mode 2: Sparse Hybrid (1–15 existing subscriptions -> keep all UUIDs + pre-build future empty folders) */
  function buildSparsePrompt(liveDoc, prefs) {
    const cfg = normalizePrefs(Object.assign({}, prefs || {}, {
      targetProduct: (prefs && prefs.targetProduct) || (liveDoc && liveDoc.lang) || 'en',
    }));
    const compact = AI.buildCompactPayload(liveDoc || { lang: cfg.prod.id, collections: [] });
    const compactText = AI.formatCompactJson(compact);
    const outLangDisplay = `${cfg.outLang.en} (${cfg.outLang.native}, BCP-47: ${cfg.outLang.code})`;

    const prompt = [
      'You are an expert personal podcast curator and information architect.',
      `I currently have a small listening library (${compact.unique_channels} subscriptions) on product \`${compact.lang}\`.`,
      'Please organize ALL existing subscriptions AND pre-build a scalable future folder blueprint so new shows have clear homes.',
      '',
      '### User Profile & Preferences',
      `- Output Language for Folder Names & Descriptions: **${outLangDisplay}**`,
      `- Target Total Folders: ~${cfg.folderCount} custom folders (including both populated and future empty folders)`,
      `- Listening Level: ${cfg.level}`,
      `- Primary Goals: ${cfg.goals}`,
      `- Interests & Domains: ${cfg.interests}`,
      `- Naming Style: ${cfg.namingStyleDesc}`,
      cfg.extraNotes ? `- Extra Constraints: ${cfg.extraNotes}` : '',
      '',
      '### Strict Safety & Structure Rules',
      '1. **Zero Unsubscribes**: EVERY existing channel `uuid` from the Compact JSON below MUST appear in at least 1 output folder.',
      '2. **Multi-Folder Encouraged**: Cross-domain channels may be placed into 2 (max 3) relevant folders using the same `uuid`.',
      '3. **Zero Fabricated UUIDs**: For future folders with no current subscriptions, set `"channels": []`. NEVER invent new UUIDs inside the JSON! Put show search recommendations OUTSIDE the JSON block.',
      `4. Write ALL folder names and descriptions in **${outLangDisplay}**. Keep each \`description\` <= 450 UTF-16 chars with \`Include / Exclude / Future examples\`.`,
      '5. If renaming an existing custom folder in place, include `"rename_from": "Exact Old Name"`. Keep default Inbox `"channels": []`.',
      '6. Return ONE valid ```json block (`schema: "ting-tree/v2"`, `channels` may be string UUID arrays).',
      '',
      '### My Existing Subscriptions (Compact JSON)',
      compactText,
    ].filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');

    return {
      mode: 'sparse',
      prompt,
      outputLanguage: cfg.outLang,
      targetProduct: compact.lang,
      existingChannelCount: compact.unique_channels,
      charCount: prompt.length,
    };
  }

  function findDefaultCollection(doc) {
    const cols = Array.isArray(doc && doc.collections) ? doc.collections : [];
    return cols.find((c) => c && (c.is_default || Number(c.collection_type) === 0)) || null;
  }

  /* Mode 3: Inbox Triage (packs ONLY folder rule table { name, description } + default inbox channels!) */
  function buildInboxTriagePrompt(liveDoc, prefs) {
    const cfg = normalizePrefs(Object.assign({}, prefs || {}, {
      targetProduct: (prefs && prefs.targetProduct) || (liveDoc && liveDoc.lang) || 'en',
    }));
    const cols = Array.isArray(liveDoc && liveDoc.collections) ? liveDoc.collections : [];
    const defCol = findDefaultCollection(liveDoc);
    const ruleTable = cols
      .filter((c) => c && !(c.is_default || Number(c.collection_type) === 0))
      .map((c) => ({
        name: P.normalizeTitle(c.name || c.title || ''),
        description: P.normalizeExcerpt(c.description || c.desc || c.excerpt || ''),
      }));

    const inboxChannels = ((defCol && defCol.channels) || []).map((raw) => {
      const ch = P.sanitizeChannel(raw);
      if (!ch) return null;
      const entry = { uuid: ch.uuid, title: ch.title || ch.uuid };
      if (ch.excerpt) entry.excerpt = ch.excerpt.length > 140 ? ch.excerpt.slice(0, 139).trimEnd() + '…' : ch.excerpt;
      if (ch.tags && ch.tags.length) entry.tags = ch.tags.slice(0, 5);
      return entry;
    }).filter(Boolean);

    const payload = {
      schema: 'ting-inbox-triage/v1',
      lang: (liveDoc && liveDoc.lang) || cfg.prod.id,
      folder_rules: ruleTable,
      inbox_channels: inboxChannels,
    };

    const prompt = [
      'You are an incremental podcast inbox sorter. Classify ONLY the newly subscribed channels in `inbox_channels` into my existing folders based on `folder_rules` — do NOT modify already-organized folders.',
      '',
      '### Strict Rules',
      '1. Use ONLY exact folder names from `folder_rules` (no inventing folders unless noted in extra rules).',
      '2. Multi-folder placement is encouraged: assign a cross-domain channel to 2 (max 3) matching folders in `folders: [...]`.',
      '3. If a channel does not fit any folder yet or needs manual review, put its `uuid` in `keep_in_inbox`.',
      '4. Every `uuid` from `inbox_channels` MUST appear in either `assignments` or `keep_in_inbox` (0 dropped channels, 0 invented UUIDs).',
      cfg.extraNotes ? `5. Extra user rules: ${cfg.extraNotes}` : '',
      '',
      '### Required Output JSON Format',
      '```json',
      '{',
      '  "assignments": [',
      '    { "uuid": "channel-uuid-1", "folders": ["Exact Folder Name A", "Exact Folder Name B"] }',
      '  ],',
      '  "keep_in_inbox": ["channel-uuid-2"]',
      '}',
      '```',
      '',
      '### Existing Folder Rules & Inbox Channels',
      JSON.stringify(payload, null, 2),
    ].filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');

    return {
      mode: 'inbox_triage',
      prompt,
      folderRuleCount: ruleTable.length,
      inboxCount: inboxChannels.length,
      payload,
      charCount: prompt.length,
    };
  }

  /* Merge AI's incremental inbox_triage result cleanly back into liveDoc WITHOUT disturbing organized folders. */
  function applyInboxTriageResult(liveDoc, triageInput) {
    if (!liveDoc || typeof liveDoc !== 'object' || !Array.isArray(liveDoc.collections)) {
      return { ok: false, doc: null, errors: ['liveDoc must be a valid Protocol v2 document'], warnings: [] };
    }
    const extracted = AI.extractJsonText(triageInput);
    if (!extracted.ok) {
      return { ok: false, doc: null, errors: ['Failed to parse triage JSON: ' + extracted.error], warnings: [] };
    }
    const data = extracted.data;
    const defCol = findDefaultCollection(liveDoc);
    if (!defCol) {
      return { ok: false, doc: null, errors: ['liveDoc has no default inbox collection'], warnings: [] };
    }

    const inboxByUuid = new Map();
    for (const rawCh of (defCol.channels || [])) {
      const ch = P.sanitizeChannel(rawCh);
      if (ch && ch.uuid) inboxByUuid.set(ch.uuid, ch);
    }

    // Deep clone collections so liveDoc is never mutated and organized folders stay 100% intact
    const outCols = liveDoc.collections.map((c) => {
      const isDefault = Boolean(c && (c.is_default || Number(c.collection_type) === 0));
      return {
        id: String((c && (c.id || c.uuid)) || '').trim(),
        name: P.normalizeTitle((c && (c.name != null ? c.name : c.title)) || ''),
        is_default: isDefault,
        collection_type: isDefault ? 0 : 1,
        description: P.normalizeExcerpt(c && (c.description != null ? c.description : (c.desc || c.excerpt || ''))),
        channels: (c.channels || []).map((x) => P.sanitizeChannel(x)).filter(Boolean),
      };
    });

    const outDef = outCols.find((c) => c.is_default);
    const colByName = new Map();
    for (const c of outCols) {
      if (!c.is_default) colByName.set(c.name, c);
    }

    const warnings = [];
    const unknownFolders = [];
    const unknownUuids = [];
    const placedMap = new Map(); // uuid -> Set<folderName>
    const explicitKeep = new Set();

    if (Array.isArray(data.keep_in_inbox)) {
      for (const item of data.keep_in_inbox) {
        const id = typeof item === 'string' ? item.trim() : (item && String(item.uuid || item.id || '').trim());
        if (id && inboxByUuid.has(id)) explicitKeep.add(id);
      }
    }

    const rawAssignments = Array.isArray(data.assignments)
      ? data.assignments
      : (Array.isArray(data.placements) ? data.placements : null);

    if (rawAssignments) {
      for (const a of rawAssignments) {
        if (!a || typeof a !== 'object') continue;
        const uuid = String(a.uuid || a.id || '').trim();
        if (!uuid) continue;
        if (!inboxByUuid.has(uuid)) {
          if (!unknownUuids.includes(uuid)) unknownUuids.push(uuid);
          continue;
        }
        const folders = Array.isArray(a.folders)
          ? a.folders
          : (typeof a.folder === 'string' ? [a.folder] : []);
        for (const rawF of folders) {
          const fname = P.normalizeTitle(rawF);
          if (!fname) continue;
          if (fname === outDef.name) {
            explicitKeep.add(uuid);
            continue;
          }
          if (!colByName.has(fname)) {
            if (!unknownFolders.includes(fname)) unknownFolders.push(fname);
            continue;
          }
          if (!placedMap.has(uuid)) placedMap.set(uuid, new Set());
          placedMap.get(uuid).add(fname);
        }
      }
    } else if (Array.isArray(data.collections)) {
      // Also support delta { collections: [{ name, channels: [uuid, ...] }] }
      for (const col of data.collections) {
        if (!col || typeof col !== 'object') continue;
        const fname = P.normalizeTitle(col.name || col.title || '');
        const isDefEntry = Boolean(col.is_default || Number(col.collection_type) === 0) || (fname && fname === outDef.name);
        for (const rawItem of (col.channels || [])) {
          const uuid = typeof rawItem === 'string' ? rawItem.trim() : (rawItem && String(rawItem.uuid || rawItem.id || '').trim());
          if (!uuid) continue;
          if (!inboxByUuid.has(uuid)) {
            if (!unknownUuids.includes(uuid)) unknownUuids.push(uuid);
            continue;
          }
          if (isDefEntry) {
            explicitKeep.add(uuid);
            continue;
          }
          if (!colByName.has(fname)) {
            if (fname && !unknownFolders.includes(fname)) unknownFolders.push(fname);
            continue;
          }
          if (!placedMap.has(uuid)) placedMap.set(uuid, new Set());
          placedMap.get(uuid).add(fname);
        }
      }
    } else {
      return {
        ok: false,
        doc: null,
        errors: ['Triage JSON must contain an "assignments" array (or delta "collections" array)'],
        warnings,
      };
    }

    let placedCount = 0;
    let multiPlacedCount = 0;
    const removedFromInbox = new Set();

    for (const [uuid, folderSet] of placedMap.entries()) {
      if (folderSet.size === 0) continue;
      const ch = inboxByUuid.get(uuid);
      placedCount++;
      if (folderSet.size > 1) multiPlacedCount++;
      for (const fname of folderSet) {
        const targetCol = colByName.get(fname);
        if (!targetCol.channels.some((x) => x.uuid === uuid)) {
          targetCol.channels.push(Object.assign({}, ch));
        }
      }
      if (!explicitKeep.has(uuid)) {
        removedFromInbox.add(uuid);
      }
    }

    // Remove placed channels from default inbox; keep unmentioned or explicitly kept inbox items (zero unsubscribes!)
    outDef.channels = outDef.channels.filter((ch) => !removedFromInbox.has(ch.uuid));

    if (unknownUuids.length > 0) {
      warnings.push(`Ignored ${unknownUuids.length} UUID(s) not present in default inbox: ${unknownUuids.slice(0, 5).join(', ')}`);
    }
    if (unknownFolders.length > 0) {
      warnings.push(`Ignored ${unknownFolders.length} unknown folder name(s): ${unknownFolders.slice(0, 5).join(', ')}`);
    }

    const outDoc = {
      schema: P.SCHEMA_V2,
      lang: liveDoc.lang || 'en',
      label: liveDoc.label,
      collections: outCols,
    };

    return {
      ok: true,
      doc: P.stripPii(outDoc),
      placedCount,
      multiPlacedCount,
      keptInInboxCount: outDef.channels.length,
      unknownFolders,
      unknownUuids,
      warnings,
      errors: [],
    };
  }

  /* One-click helper: strip any AI-fabricated / non-live channels before allowNewSubscribes: false import. */
  function stripExampleChannels(docOrRawText, liveDoc) {
    const extracted = AI.extractJsonText(docOrRawText);
    if (!extracted.ok) {
      return {
        ok: false,
        doc: null,
        strippedCount: 0,
        strippedSamples: [],
        warnings: [],
        errors: ['Failed to parse JSON: ' + extracted.error],
      };
    }
    const raw = extracted.data;
    if (!Array.isArray(raw.collections)) {
      return {
        ok: false,
        doc: null,
        strippedCount: 0,
        strippedSamples: [],
        warnings: [],
        errors: ['Missing collections array'],
      };
    }

    const liveUuids = new Set();
    if (liveDoc && Array.isArray(liveDoc.collections)) {
      for (const c of liveDoc.collections) {
        for (const ch of ((c && c.channels) || [])) {
          const id = ch && String(ch.uuid || ch.id || '').trim();
          if (id) liveUuids.add(id);
        }
      }
    }
    if (liveDoc && liveDoc.integrity && Array.isArray(liveDoc.integrity.orphans)) {
      for (const o of liveDoc.integrity.orphans) {
        const id = o && String(o.uuid || o.id || '').trim();
        if (id) liveUuids.add(id);
      }
    }

    let strippedCount = 0;
    const strippedSamples = [];
    const cleanedCols = raw.collections.map((c) => {
      if (!c || typeof c !== 'object') return c;
      const inChs = Array.isArray(c.channels) ? c.channels : [];
      const kept = [];
      for (const item of inChs) {
        const uuid = typeof item === 'string'
          ? item.trim()
          : (item && typeof item === 'object' ? String(item.uuid || item.id || '').trim() : '');
        if (uuid && liveUuids.has(uuid)) {
          kept.push(item);
        } else {
          strippedCount++;
          if (strippedSamples.length < 10) {
            const label = (item && typeof item === 'object' && (item.title || item.name))
              ? `${item.title || item.name} (${uuid || 'no-uuid'})`
              : (uuid || String(item));
            strippedSamples.push(label);
          }
        }
      }
      return Object.assign({}, c, { channels: kept });
    });

    const outDoc = Object.assign({}, raw, {
      schema: raw.schema || P.SCHEMA_V2,
      collections: cleanedCols,
    });

    const warnings = [];
    if (extracted.strippedProse) warnings.push('Stripped surrounding Markdown/prose from AI output.');
    if (strippedCount > 0) warnings.push(`Stripped ${strippedCount} non-live/example channel(s).`);

    return {
      ok: true,
      doc: P.stripPii(outDoc),
      strippedCount,
      strippedSamples,
      warnings,
      errors: [],
    };
  }

  return {
    STARTER_TEMPLATES: Object.freeze(listStarterTemplates()),
    INSPIRATION_CHIPS,
    MODIFICATION_IDEAS,
    listStarterTemplates,
    getStarterTemplate,
    buildBlueprintPrompt,
    buildSparsePrompt,
    buildInboxTriagePrompt,
    applyInboxTriageResult,
    stripExampleChannels,
  };
});
