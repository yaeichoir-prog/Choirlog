/** ChoirLog Song Database (Digital Archive) Module */
// ============================================================================
// ChoirLog 機能モジュール⑥：楽曲データベース（デジタル書庫・選曲DB）[v19]
// ============================================================================
// 配置先：js/song_database.js
// ・閲覧／多軸検索／参考音源試聴／Drive楽譜フォルダ起動：部員全員が利用可能
// ・楽曲の追加／編集／削除／CSV・スプレッドシート一括取込：顧問・ボイストレーナー・伴奏者（canEditSongDatabase()）
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. 初期収録データ（合唱部デジタル書庫 147曲）
// ----------------------------------------------------------------------------
window.DEFAULT_SONG_DATABASE = [
  {"id":"rep_001","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"鴎","composer":"木下牧子","duration":"3:20","performanceHistory":"","note":"4声","folderUrl":"https://drive.google.com/drive/folders/13oER_VmAvUOhe3LQ21YVqkNgc-LX6ar9?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://youtu.be/ilIYzWG8APc?si=avG9c4OkSokQ7XJN"},
  {"id":"rep_002","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"鴎","composer":"木下牧子","duration":"3:20","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1a8FhX9fJ8TJw_6jfENGZsEIaqgLaEhgi?usp=drive_link","sheetStatus":"drive","practiceAudio":"△（一部あり）","referenceUrl":""},
  {"id":"rep_003","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"みえないはばたき","composer":"信長貴富","duration":"2:20","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/13g7RrN7jeCF3NP3BSwGXhpFyjMO4Th5j?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://www.youtube.com/watch?v=pM5vJomqS-g&list=RDpM5vJomqS-g&start_radio=1"},
  {"id":"rep_004","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Miserere","composer":"Eva Ugalde","duration":"4:20","performanceHistory":"埼玉芸総 2026冬関東\n早稲田女子 2025夏 関東\nトロサール国際合唱コンクール課題曲","note":"最大8声、約20人程度は必須","folderUrl":"https://drive.google.com/drive/folders/12SAFQoSBrhqKbBu4WnbuUatTccIJvDxV?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/5rYuUfYNQQQ?si=fIHylTMoZtqOtz4_"},
  {"id":"rep_005","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"にじいろの魚","composer":"木下牧子","duration":"3:20","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1p2UOu1EaKJpR32EfCptcoHLcjtolcjkq?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://youtu.be/cefIotfxKcU?si=H-wdw4-IiWCozB0k"},
  {"id":"rep_006","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"逝く夏の歌","composer":"信長貴富","duration":"3:40","performanceHistory":"2022冬？関東","note":"５パート（本来は６）","folderUrl":"https://drive.google.com/drive/folders/1lCr9mRryRIRiWDSbSXoo8guTkO54SFmx?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://www.youtube.com/watch?v=pHJwcXUa5aA&list=RDpHJwcXUa5aA&start_radio=1"},
  {"id":"rep_007","usage":"アンサンブル","voicing":"混声","suiteName":"そのあと","suiteOrder":4,"title":"花と画家","composer":"上田真樹","duration":"3:30","performanceHistory":"2026 弥栄校外","note":"","folderUrl":"https://drive.google.com/drive/folders/1pEstCdgTu2S6PJ63CmhmSeEgi6wqFrrv?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/GmbI0f8w2H4?si=JDnZqFuRfca7sd3V&t=436"},
  {"id":"rep_008","usage":"アンサンブル","voicing":"混声","suiteName":"そのあと","suiteOrder":1,"title":"はる","composer":"上田真樹","duration":"2:40","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1pEstCdgTu2S6PJ63CmhmSeEgi6wqFrrv?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/GmbI0f8w2H4?si=M2yFaTEN_hc6YGS1&t=2"},
  {"id":"rep_009","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"風のうた","composer":"三宅悠太","duration":"6:00","performanceHistory":"2023高文連","note":"最初にボカリーゼあり。除くと5:00","folderUrl":"https://drive.google.com/drive/folders/1fpihTSoKDh3f2m34F3Yt1nmaju0LmZRi?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=V1f4eHVw7W4&list=RDV1f4eHVw7W4&start_radio=1"},
  {"id":"rep_010","usage":"コンクール","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"風のうた","composer":"三宅悠太","duration":"6:00","performanceHistory":"2025武庫川（全国A）\n2025坂出（全国B）","note":"最初にボカリーゼあり。除くと5:00","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_011","usage":"コンクール〇","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"明るさ","composer":"土田豊貴","duration":"5:10","performanceHistory":"2024夏","note":"","folderUrl":"https://drive.google.com/drive/folders/1-yRxqVvaRV9SV2ZPJVZYnpPCvbI20boc?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=5BSS01mjsk4&list=RD5BSS01mjsk4&start_radio=1"},
  {"id":"rep_012","usage":"","voicing":"混声、ピアノ","suiteName":"超訳 恋愛詩集Ⅰ","suiteOrder":1,"title":"原文 国破れて山河在り","composer":"信長貴富","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_013","usage":"","voicing":"混声、ピアノ","suiteName":"超訳 恋愛詩集Ⅰ","suiteOrder":1,"title":"超訳 国破れて山河あり","composer":"信長貴富","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_014","usage":"","voicing":"混声、ピアノ","suiteName":"超訳 恋愛詩集Ⅰ","suiteOrder":null,"title":"原文 夜露のように消え失せろ","composer":"信長貴富","duration":"2:50","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/jYJPDOZgny4?si=PuFdbAy_HED7o9kz"},
  {"id":"rep_015","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"超訳 恋愛詩集Ⅰ","suiteOrder":null,"title":"超訳 夜露のように消え失せろ","composer":"信長貴富","duration":"5:00","performanceHistory":"2025夏多摩\n2025出雲北稜（全国）","note":"","folderUrl":"https://drive.google.com/drive/folders/1MhrHnupm1XfWHNmGiWmnVdiCkROXqiyQ?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/jYJPDOZgny4?si=ZA_jgymN2nCxSPOf&t=169"},
  {"id":"rep_016","usage":"コンクール〇","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"冬の底で","composer":"宮本正太郎","duration":"2:20","performanceHistory":"2025大綱（全国中）","note":"変拍子を自分たちで練習できるか。１曲はとても短い","folderUrl":"https://drive.google.com/drive/folders/1k8_q-uewYYGbL4tLwd0sUE8tnH0DGsdt?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/0LZPfHmst6E?si=BoEUocJAdDiFLI4O"},
  {"id":"rep_017","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"冬の底で","composer":"宮本正太郎","duration":"2:20","performanceHistory":"2025伏見（全国中）\n2025専修大松戸（全国中）","note":"変拍子を自分たちで練習できるか。１曲はとても短い","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/qc1dhRqAWv0?si=KHQD_lq30NHSs-Jd"},
  {"id":"rep_018","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"小さな空","composer":"武満徹","duration":"5:00","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1_XwUSExBwZO4QP14JZ6SfqNNswkjCVQw?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/D3cnK19n_NE?si=wjqx21GSYdCOrYN3"},
  {"id":"rep_019","usage":"愛唱歌","voicing":"","suiteName":"","suiteOrder":null,"title":"ちゅーる","composer":"","duration":"","performanceHistory":"","note":"伴奏譜のみ","folderUrl":"https://drive.google.com/drive/folders/1vDP1ClkmeIXxDClntE2hLm01HjB1ZGe1?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_020","usage":"愛唱歌","voicing":"","suiteName":"","suiteOrder":null,"title":"アパラチ","composer":"","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1lpzcKMcup5PXJWoDFk--gYEBOii3-mle?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_021","usage":"愛唱歌","voicing":"","suiteName":"","suiteOrder":null,"title":"swing","composer":"","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/13MVG10tAF11t-gCAVL9R5-kirA-vzoY4?usp=drive_link","sheetStatus":"drive","practiceAudio":"△（一部あり）","referenceUrl":""},
  {"id":"rep_022","usage":"アンサンブル","voicing":"男声","suiteName":"いつからか野に立って","suiteOrder":null,"title":"虹","composer":"木下牧子","duration":"3:00","performanceHistory":"2025アンコン","note":"","folderUrl":"https://drive.google.com/drive/folders/1gaqUUlYnvEJXI2BuxyEVunnrl0KWH2bj?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/KSX0x0Uf_XM?si=hHKn0hoHDQLhgukI"},
  {"id":"rep_023","usage":"アンサンブル","voicing":"女声","suiteName":"等圧線","suiteOrder":null,"title":"リフレイン","composer":"信長貴富","duration":"5:00","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1iZnL3nTYghyRCTB2WZe1gjjD4k-rDCJ4?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://youtu.be/z3UAZL7Z9U0?si=iQ1LkqdUQfsLkGXM"},
  {"id":"rep_024","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"たたえよ、シオン","composer":"土田豊貴","duration":"","performanceHistory":"2025清泉（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_025","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"こいうた","suiteOrder":1,"title":"恋唄・空","composer":"信長貴富","duration":"4:40","performanceHistory":"2025松江北（全国A）","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/RvVL6YwMDwU?si=XU_5f0XefG9xya-b"},
  {"id":"rep_026","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"ぼくの村は戦場だった","composer":"信長貴富","duration":"","performanceHistory":"2025熊本合同（全国A）\n2025盛岡第四（全国A）","note":"講評で選曲が酷評。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_027","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"火のツィテラ","composer":"コチャール","duration":"","performanceHistory":"2025桜花（全国A）","note":"普段からハンガリー語に親しんでいると良い。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_028","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"火へのオード","composer":"鈴木輝昭","duration":"","performanceHistory":"2025帯広三条（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_029","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"さすらいおもいで","composer":"宮本正太郎","duration":"","performanceHistory":"2025国府台（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_030","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"yes","composer":"信長貴富","duration":"","performanceHistory":"2025豊島岡女子（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_031","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"女の肖像","composer":"高嶋みどり","duration":"","performanceHistory":"2025豊島岡女子（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_032","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"さようならのように","composer":"信長貴富","duration":"","performanceHistory":"2025必由館（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_033","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"太陽の娘","composer":"鈴木輝昭","duration":"","performanceHistory":"2025安積黎明（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_034","usage":"△","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"定点観測","composer":"宮本正太郎","duration":"4:30","performanceHistory":"2025盛岡第四（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/PyrYAhRthVM?si=OmqGozXBh3M8PDFu"},
  {"id":"rep_035","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Ave Maria","composer":"ストラヴィンスキー","duration":"","performanceHistory":"2025南昌みらい（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_036","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"「ミサ」/「古い詩文による歌」","composer":"ヒンデミット","duration":"","performanceHistory":"2025南昌みらい（全国A）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_037","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"木とともに 人ともに","composer":"三善晃","duration":"","performanceHistory":"2025日向学院（全国A）\n2025綾川（全国中）","note":"「無窮連祷」の副題。それを意味するピアノが脈々と弾かれているため、言葉だけでどう動かしたいかだけではなく、ピアノを感じられると良い。二度ほど山場がある。「くしゃみ」を実際に寄せる工夫も面白い。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_038","usage":"コンクール","voicing":"女声、ピアノ","suiteName":"たましいのスケジュール","suiteOrder":null,"title":"影絵","composer":"横山潤子","duration":"5:40","performanceHistory":"2025仁愛女子（全国A）","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=v41k4VYnS-o&list=RDhdfZR2x6vzo&index=3"},
  {"id":"rep_039","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"ガブリエラ・ミストラルの二つの詩","composer":"信長貴富","duration":"","performanceHistory":"2025高知学芸（全国A）\n2025松山女子（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_040","usage":"△","voicing":"女声","suiteName":"","suiteOrder":null,"title":"ひとめぐり","composer":"三宅悠太","duration":"","performanceHistory":"2025大妻中野（全国B）","note":"レガート、カンタービレがポイント","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_041","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"どんな鳥も・・・","composer":"土田豊貴","duration":"","performanceHistory":"2025鹿児島（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_042","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"ミサ・ブレヴィス”クワトロ・ラガッツィ”","composer":"千原英喜","duration":"","performanceHistory":"2025埼玉栄（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_043","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"春と修羅","composer":"信長貴富","duration":"","performanceHistory":"2025北海道科学（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_044","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"神の威厳","composer":"バーバー","duration":"","performanceHistory":"2025岡山東（全国B）","note":"歌詞への感性を高める","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_045","usage":"難曲","voicing":"混声","suiteName":"","suiteOrder":null,"title":"愛の天文学","composer":"土田豊貴","duration":"","performanceHistory":"2025神戸大付属（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_046","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"五つの願い","composer":"三善晃","duration":"","performanceHistory":"2025郡山（全国B）","note":"smorz.は綺麗に","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_047","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"譚詩頌五花","composer":"鈴木輝昭","duration":"","performanceHistory":"2025浦和第一（全国B）","note":"pのオスティナートが聴きどころ","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_048","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"青いメッセージ","composer":"高嶋みどり","duration":"","performanceHistory":"2025岡崎（全国B）","note":"C-durからのDes-durの変化が面白い","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_049","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"神経細胞","composer":"宮本正太郎","duration":"","performanceHistory":"2025星野（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_050","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"神々の母に捧げる詩","composer":"信長貴富","duration":"","performanceHistory":"2025清教（全国B）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_051","usage":"演奏会","voicing":"混声","suiteName":"","suiteOrder":null,"title":"だいたい茜いろ","composer":"土田豊貴","duration":"","performanceHistory":"2025安岡（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_052","usage":"難曲","voicing":"混声","suiteName":"","suiteOrder":null,"title":"恋の色彩（全曲）","composer":"田畠佑一","duration":"","performanceHistory":"","note":"迫力があって楽しいですが、\n難しいです。やるのは厳しい。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/MC7nqfAny5Q?si=HC_8EcF-M2kKEARA"},
  {"id":"rep_053","usage":"演奏会","voicing":"混声","suiteName":"","suiteOrder":null,"title":"はる","composer":"信長貴富","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_054","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"地球へのバラード","composer":"三善晃","duration":"","performanceHistory":"2025郡山（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_055","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"５つの讃歌","composer":"ラインベルガー","duration":"","performanceHistory":"2025郡山（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_056","usage":"難曲","voicing":"混声","suiteName":"あやとりの記","suiteOrder":null,"title":"鋸曳き唄","composer":"荻久保和明","duration":"","performanceHistory":"2025府中第四（全国中）","note":"この学校の十八番。\n大人数かつ深い発声が必要。\n民謡的な要素が多い。\n固めの発声ができるとよい。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/S_SFWnkLFLQ?si=TTklygwrPZAUVJM3"},
  {"id":"rep_057","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"天草雅歌（第二集）","suiteOrder":1,"title":"日ごとに","composer":"千原英喜","duration":"4:30","performanceHistory":"2025府中第四（全国中）","note":"4度のハモリが多く、民謡的な印象\n難易度は思ったよりは高くない。\nのびやかに歌うことはできそう。\n男声が厚い必要がある。","folderUrl":"https://drive.google.com/drive/folders/1SUJ1VGO2bsGmYrF5OYprDwqWoQmIxJUo?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/p2nO0L0xC_Y?si=3JfbtGmqBCZ0cH4a"},
  {"id":"rep_058","usage":"難曲","voicing":"混声","suiteName":"天草雅歌（第二集）","suiteOrder":2,"title":"鵠","composer":"千原英喜","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_059","usage":"コンクール","voicing":"混声","suiteName":"天草雅歌（第二集）","suiteOrder":3,"title":"さならずば","composer":"千原英喜","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/vsH3_Vk09kk?si=Xj__Til5MLpKCws4"},
  {"id":"rep_060","usage":"コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"太陽は宇宙を飛び出した","composer":"信長貴富","duration":"3:40","performanceHistory":"2025清泉（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=-gUKY3ptiuE&list=RD-gUKY3ptiuE&start_radio=1"},
  {"id":"rep_061","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"音楽","composer":"土田豊貴","duration":"","performanceHistory":"2025清泉（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_062","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Ave Maria","composer":"シュトローバッハ","duration":"","performanceHistory":"2025豊岡女子（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_063","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"映像Ⅰ","composer":"尾形敏幸","duration":"","performanceHistory":"2025豊岡女子（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_064","usage":"コンクール〇","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"空をかついで","composer":"三宅悠太","duration":"4:20","performanceHistory":"2025大綱（全国中）\n2025四天王寺（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/hdfZR2x6vzo?si=f852Fp5v5_hT8O6g"},
  {"id":"rep_065","usage":"コンクール〇","voicing":"女声、ピアノ","suiteName":"星の迷い子たち","suiteOrder":null,"title":"にじ","composer":"横山潤子","duration":"3:30","performanceHistory":"2025栄東（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=7O7t41gxgV0&list=RD7O7t41gxgV0&start_radio=1"},
  {"id":"rep_066","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"雪は歌う","composer":"サルマント","duration":"","performanceHistory":"2025栄東（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_067","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"ひかりのものがたり","composer":"横山潤子","duration":"","performanceHistory":"2025武庫川女子（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_068","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"のはらうた１","composer":"三宅悠太","duration":"","performanceHistory":"2025武庫川女子（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_069","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"三つの抒情","composer":"三善晃","duration":"","performanceHistory":"2025郡山第七（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_070","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"主よ讃えよ","composer":"ジェンジェシ","duration":"","performanceHistory":"2025郡山第七（全国中）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_071","usage":"難曲","voicing":"女声","suiteName":"","suiteOrder":null,"title":"風紋","composer":"宮本正太郎","duration":"","performanceHistory":"2025郡山第五（全国中）","note":"かなり難しい。難曲","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_072","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"かなしみについて","composer":"三善晃","duration":"","performanceHistory":"2025出水（全国中）","note":"大人よりの発声を","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_073","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"露営のともしび","composer":"高嶋みどり","duration":"3:10","performanceHistory":"2025早稲女子（全国）\n2025アンコン銀","note":"男声も交えてもOK。ゆっくり歌わなければならないが拍節的にはならないように\n年齢層的には結構高めな印象の曲。","folderUrl":"https://drive.google.com/drive/folders/1sFls8JUMwTfkZXhIGZ4LBJ7rdORjRfam?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/g3DFzAcryH8?si=jCGvyTI8GPepgqlg"},
  {"id":"rep_074","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"未確認飛行物体","suiteOrder":null,"title":"風","composer":"横山潤子","duration":"4:20","performanceHistory":"2024高文連3位","note":"男声ソロあり","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/xsn_-2vF03U?si=qMQaYleGXLwGMAAZ"},
  {"id":"rep_075","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"終わりのない歌","suiteOrder":null,"title":"あなたのことを","composer":"上田真樹","duration":"3:20","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1cAGocShPu1SPUujq5yhUq00Ek8jIxFu3?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/O8VrMf82Hxg?si=1x125LvnYit3Fcdf"},
  {"id":"rep_076","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"鳥","composer":"上田真樹","duration":"5:30","performanceHistory":"","note":"全体合唱向け。まあまあ大編成が良い。","folderUrl":"https://drive.google.com/drive/folders/1cWszQoJnFfbu_wbpmUYRPIyt8oRbWmet?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/Ts_2sxQBwRw?si=JNGE6dJji5dCBpvg"},
  {"id":"rep_077","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"たましいのスケジュール","suiteOrder":null,"title":"たましいのスケジュール","composer":"横山潤子","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/zCbuHqoc0Go?si=vyFRcKcVxeg5JHYj"},
  {"id":"rep_078","usage":"コンクール〇","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"ここに海があって","composer":"横山潤子","duration":"4:20","performanceHistory":"","note":"少し幼めの印象。（横山作品全般）\n男声が多少薄くても何とかなりそう。ただ、風の方が聴きごたえがあったと思う。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/LorZTyHFa3s?si=4eOWVJ63CwgozxEd"},
  {"id":"rep_079","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"On suuri sun rantas autius","composer":"SUOMALAINEN KANSANSAVELMA","duration":"2:40","performanceHistory":"","note":"最小５人。ソロ二人。","folderUrl":"https://drive.google.com/drive/folders/1Vv6jIPLIKeFkRjWJdKIv6JOlxBteXN7u?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/JvezeDomChk?si=MiN7rOJMs7lnngPA"},
  {"id":"rep_080","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"４４わのべにすずめ","composer":"木下牧子","duration":"","performanceHistory":"2026アンコン相模原中等（関東）","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/sdpQmt5U2J8?si=Ny2A78OyMBr5QTTG"},
  {"id":"rep_081","usage":"コンクール〇","voicing":"女声、ピアノ","suiteName":"不可思議のポルトレ","suiteOrder":null,"title":"明日","composer":"信長貴富","duration":"5:40","performanceHistory":"2025女子","note":"発声的にも丁度良いのでは？","folderUrl":"https://drive.google.com/drive/folders/17zhpzbmPIJy--yIotR9ymywr_pW_bNFv?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/cum9A0tcYBQ?si=f6Vqdlko-wGBSo3M"},
  {"id":"rep_082","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Egyetem, begyetem","composer":"コダーイ","duration":"","performanceHistory":"2026冬星野（関東）\n2025夏 相模原中等\n弥栄 姉妹校交流","note":"マジャール語","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_083","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"音楽の木","composer":"三宅悠太","duration":"","performanceHistory":"2022 東京総体\n2025 合唱部定演","note":"","folderUrl":"https://drive.google.com/drive/folders/17zfogzzmVSicCionIwBaoIXvgtYl54AM?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/ethEYt1Z1LQ?si=0cfnORjMuJA8yYbq"},
  {"id":"rep_084","usage":"コンクール","voicing":"混声","suiteName":"天使のいる構図","suiteOrder":3,"title":"Tempestoso","composer":"松本望","duration":"","performanceHistory":"2025夏 Nコン本選 銅","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_085","usage":"コンクール","voicing":"混声","suiteName":"天使のいる構図","suiteOrder":5,"title":"Finale","composer":"松本望","duration":"","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_086","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Ave Maria","composer":"F. Biebl","duration":"","performanceHistory":"2024弥栄 定演\n2024 弥栄 姉妹校交流","note":"7パート","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_087","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Ave Maria","composer":"F. Biebl","duration":"","performanceHistory":"","note":"7パート","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_088","usage":"アンサンブル","voicing":"男声","suiteName":"","suiteOrder":null,"title":"Ave Maria","composer":"F. Biebl","duration":"","performanceHistory":"","note":"7パート","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_089","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"海のあなたの","composer":"上田真樹","duration":"2:00","performanceHistory":"","note":"難易度が高めアンサンブル。","folderUrl":"https://drive.google.com/drive/folders/1t1txMan7CfsrWQkvSlb6CJUfSSNReOWk?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/fa4MIjQIx7Y?si=BOpIbI3WNIt587dB"},
  {"id":"rep_090","usage":"△","voicing":"女声","suiteName":"","suiteOrder":null,"title":"海のあなたの","composer":"上田真樹","duration":"2:00","performanceHistory":"","note":"混声の方が良い。印象が薄い。","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_091","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Cantemus！","composer":"バールドシュ","duration":"2:30","performanceHistory":"","note":"カンテムス合唱団に献呈された曲。この曲からCantemus Choirと呼ばれるように。\n演奏会のはじめなどで利用すると迫力と展開のある良い曲。","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/wtymLHdGmB4?si=N3Q2kFhZiIpimyeA"},
  {"id":"rep_092","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"新しい歌","suiteOrder":null,"title":"一詩人の最後の歌","composer":"信長貴富","duration":"5:10","performanceHistory":"2024弥栄卒演","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/Cf9osAZIVXE?si=OVqLKaTCvVPMj1Dy"},
  {"id":"rep_093","usage":"アンサンブル","voicing":"混声","suiteName":"新しい歌","suiteOrder":null,"title":"うたをうたうとき","composer":"信長貴富","duration":"2:30","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_094","usage":"アンサンブル","voicing":"女声","suiteName":"新しい歌","suiteOrder":null,"title":"うたをうたうとき","composer":"信長貴富","duration":"2:30","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_095","usage":"演奏会","voicing":"男声","suiteName":"","suiteOrder":null,"title":"酒頌","composer":"上田真樹","duration":"2:30","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1_9gBNlZqwQjsbZ6JqA5tYsoi3vhl5D0T?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇（ショート版）","referenceUrl":"https://youtu.be/cudBJYLfU64?si=DIybVsZVAGsY37ey"},
  {"id":"rep_096","usage":"演奏会","voicing":"混声","suiteName":"","suiteOrder":null,"title":"酒頌","composer":"上田真樹","duration":"2:30","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/eY41m9bvae8?si=-M-OsxhFfW505EbU"},
  {"id":"rep_097","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"ヒスイ","composer":"信長貴富","duration":"4:03","performanceHistory":"2024生田","note":"和声が分厚く、アカペラで推進力をもって演奏するのが大変。","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/ePSCkY8XEWw?si=S_ag4h40PPu2gMcY"},
  {"id":"rep_098","usage":"演奏会","voicing":"混声","suiteName":"となり","suiteOrder":null,"title":"窓のとなりに","composer":"宮本正太郎","duration":"4:00","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":""},
  {"id":"rep_099","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"鳥よ空へ","composer":"信長貴富","duration":"5:30","performanceHistory":"2023Nコン課題曲","note":"","folderUrl":"https://drive.google.com/drive/folders/105d8ju4wPBm0bpTy6vJy0gmhD4wq_RBB?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/H2f650US7uU?si=YymTrSYKoTlleKnv"},
  {"id":"rep_100","usage":"","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"明日のノート","composer":"松下耕","duration":"5:00","performanceHistory":"2024Nコン課題曲","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/wMkmCXYAsw4?si=zSK7583mUmLPqIwt"},
  {"id":"rep_101","usage":"演奏会","voicing":"混声","suiteName":"","suiteOrder":null,"title":"こころようたえ","composer":"信長貴富","duration":"3:50","performanceHistory":"2025弥栄定演","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/g6f2fxFXYVY?si=DpGbiZChlqsjYsGR"},
  {"id":"rep_102","usage":"","voicing":"男声","suiteName":"","suiteOrder":null,"title":"こころようたえ","composer":"信長貴富","duration":"3:50","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/Qd8DM1uRQ6U?si=hHxhyA4bOqI6c1Pr"},
  {"id":"rep_103","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"わが抒情詩","composer":"千原英喜","duration":"4:00","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/EAOXWCyLQFE?si=R7DeuhNRzq4__l8_"},
  {"id":"rep_104","usage":"演奏会","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"アリエッティ","composer":"","duration":"","performanceHistory":"2026 声楽有志","note":"","folderUrl":"https://drive.google.com/drive/folders/1lKNQFFjt5lSZInPC7p1oLVMJSbnF_vBL?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_105","usage":"演奏会","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Jubilate Deo","composer":"コチャール","duration":"","performanceHistory":"弥栄姉妹校 全体合唱","note":"2群合唱","folderUrl":"https://drive.google.com/drive/folders/1311ut8dPg67XtbOItwJQldAMxm2yp8qZ?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_106","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"合唱","composer":"信長貴富","duration":"3:20","performanceHistory":"2026校外","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/LEoaNGaeDPU?si=sQeE-md8NI8aTAXC"},
  {"id":"rep_107","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"帰郷","composer":"三宅悠太","duration":"5:30","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/10oS5O19pt_CJQwjWOuGuEG9GaLla_Pol?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/n0GYUil0yII?si=yo5mMHRJs2z5WnwS"},
  {"id":"rep_108","usage":"アンサンブル","voicing":"混声","suiteName":"","suiteOrder":null,"title":"紙風船","composer":"上田真樹","duration":"3:00","performanceHistory":"2025 弥栄 定演 姉妹校交流","note":"","folderUrl":"https://drive.google.com/drive/folders/1OS2LZA1jX8TeCUeWQwfgO0Er7H1VlKci?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/5BxHbk_iL34?si=itOKdA3qXiGltam7"},
  {"id":"rep_109","usage":"アンサンブル/コンクール","voicing":"男声","suiteName":"ティオの夜の旅","suiteOrder":null,"title":"祝福","composer":"木下牧子","duration":"4:10","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1AnKrQp63wak5weixA_gIe1MyXw5Weiv_?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/EUXc2Aqgj_A?si=ircQL-CJZmEGCf1Q"},
  {"id":"rep_110","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"ティオの夜の旅","suiteOrder":null,"title":"祝福","composer":"木下牧子","duration":"4:10","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1DLbqJA5jYl1FyIws1TsMpZzGdgUeBTyL?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/4TnHUAVUwaA?si=Nxq_nltM9SsJOoi3"},
  {"id":"rep_111","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"この朝の空は","composer":"土田豊貴","duration":"4:55","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1ZUPZzTOlT3-BxUxamywc9b4f6PnMa4cj?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":"https://youtu.be/HRM1h0sWy0s?si=NeebaXmmay-AaP-p"},
  {"id":"rep_112","usage":"演奏会","voicing":"混声","suiteName":"","suiteOrder":null,"title":"世界中の幸せの量がいっていだったとしたら","composer":"宮本正太郎","duration":"5:15","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/RGCWCQ3cMrE?si=nOSJXKWUhlGtqOqt"},
  {"id":"rep_113","usage":"コンクール","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"意匠、その儚い雪や夢の影に","composer":"宮本正太郎","duration":"6:00","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/eWIHnS4bXPk?si=tcKVRYTclIuWMlQV"},
  {"id":"rep_114","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"名前のない空を見上げて","composer":"宮本正太郎","duration":"5:50","performanceHistory":"","note":"作曲：玉置浩二 編曲：宮本 正太郎","folderUrl":"","sheetStatus":"none","practiceAudio":"","referenceUrl":"https://youtu.be/yWXkTbFjhOM?si=RY3NhcyEKz78apbR"},
  {"id":"rep_115","usage":"難曲","voicing":"混声","suiteName":"二つの理由","suiteOrder":null,"title":"生きる理由","composer":"三宅悠太","duration":"5:50","performanceHistory":"","note":"変拍子＋男性Div Sop Solo","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://youtu.be/Wb2Jq_mhi3I?si=pIyopK2GyW2elZqY"},
  {"id":"rep_116","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"二つの理由","suiteOrder":null,"title":"私が歌う理由","composer":"三宅悠太","duration":"4:10","performanceHistory":"2023 弥栄アンコン","note":"アルトsolo","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/Wb2Jq_mhi3I?si=s5rO4YQ-lflmHFLr&t=351"},
  {"id":"rep_117","usage":"△","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"鼓動（全曲）","composer":"森山至貴","duration":"","performanceHistory":"","note":"演奏会のような曲だが、それにしては難しい。\nコスパが悪い","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_118","usage":"愛唱歌","voicing":"混声","suiteName":"","suiteOrder":null,"title":"A CARIBBEAN PARTY","composer":"","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/175rvDl_atB4SKrVXBKAS2zgTVIY6XWdl?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_119","usage":"愛唱歌","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"愛は時を超えて","composer":"岩本達明","duration":"","performanceHistory":"","note":"編曲：岩本達明","folderUrl":"https://drive.google.com/drive/folders/1hg_IKeDi4yE1NC-0tlZxkwUjOU9eXHQK?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_120","usage":"愛唱歌","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"虹","composer":"森山直太朗","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/12zT5CpI7PbdtlFNsGN8GJgO6hoqKGpGJ?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_121","usage":"愛唱歌","voicing":"混声","suiteName":"","suiteOrder":null,"title":"アイノカタチ","composer":"","duration":"","performanceHistory":"","note":"コード譜","folderUrl":"https://drive.google.com/drive/folders/1CDD2qKHsObv-P4wQ224BMv_fCm4E7pJq?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_122","usage":"愛唱歌","voicing":"混声","suiteName":"","suiteOrder":null,"title":"自由への讃歌","composer":"","duration":"","performanceHistory":"","note":"コード譜","folderUrl":"https://drive.google.com/drive/folders/1V9VgUZ18QC9rk0rSK8sXxEYmozavGpu2?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_123","usage":"愛唱歌","voicing":"女声、ピアノ","suiteName":"","suiteOrder":null,"title":"音楽界のリハーサル","composer":"","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1naiZYmM64Mr5osoyps6WKt-eMDTR7lxf?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_124","usage":"演奏会","voicing":"混声、ピアノ","suiteName":"","suiteOrder":null,"title":"Carmina Brana","composer":"カール・オルフ","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1cDve0NWqR4bN88gg0Alr1Xt3EfqOpXLY?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_125","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Il est bel et bon","composer":"Pierre Passerau","duration":"1:40","performanceHistory":"2026冬 大宮（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=_oOfKoUlxFg&list=RD_oOfKoUlxFg&start_radio=1"},
  {"id":"rep_126","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Sicut cervus desiderat","composer":"パレストリーナ","duration":"3:20","performanceHistory":"2026冬 大宮（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=0yd5EE0hAB8&list=RD0yd5EE0hAB8&start_radio=1"},
  {"id":"rep_127","usage":"","voicing":"女声","suiteName":"","suiteOrder":null,"title":"ダナダナ","composer":"バールドシュ","duration":"1:40","performanceHistory":"2026冬 川越女子（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":""},
  {"id":"rep_128","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"ダナダナ","composer":"バールドシュ","duration":"1:40","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=2ysFzRs5kT4&list=RD2ysFzRs5kT4&start_radio=1"},
  {"id":"rep_129","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"平原の岩山","composer":"バールドシュ","duration":"4:10","performanceHistory":"2026冬 川越女子（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=ifMwwwajJ1k&list=RDifMwwwajJ1k&start_radio=1"},
  {"id":"rep_130","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Laudate...","composer":"Dubra","duration":"1:40","performanceHistory":"2026冬 浦和第一（銀）\n2026冬 神奈川学園女子 （関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=VR6HSmihENs&list=RDVR6HSmihENs&start_radio=1"},
  {"id":"rep_131","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Sing a Song of Sixpence","composer":"ジョン・ルター","duration":"2:20","performanceHistory":"2026冬 大宮（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=8yi1ODxJI9E&list=RD8yi1ODxJI9E&start_radio=1"},
  {"id":"rep_132","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"","suiteOrder":null,"title":"I Will Lift Mine Eyes","composer":"ルーンシュタッド","duration":"3:40","performanceHistory":"2026冬 大宮（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=r_8O_4B5kvs&list=RDr_8O_4B5kvs&start_radio=1"},
  {"id":"rep_133","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Virágsirató","composer":"カライ","duration":"5:00","performanceHistory":"2026冬 栄東（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=PeTkJN9aJZg&list=RDPeTkJN9aJZg&start_radio=1"},
  {"id":"rep_134","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Katalinka","composer":"コダーイ","duration":"1:00","performanceHistory":"2026冬 星野（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/QUFMZNbvmJI?si=1iDmzrYb-94Jneyr"},
  {"id":"rep_135","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"turot eszik a cigany","composer":"コダーイ","duration":"2:20","performanceHistory":"2026冬 星野（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/lcgLk_QojYc?si=YnODrjWBHeLTaXX0"},
  {"id":"rep_136","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"なみだうた","suiteOrder":null,"title":"雨のあと","composer":"信長貴富","duration":"3:10","performanceHistory":"2026冬 松山女子（関東）","note":"","folderUrl":"","sheetStatus":"available","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=9e7JuTERTRM&list=RD9e7JuTERTRM&start_radio=1"},
  {"id":"rep_137","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"なみだうた","suiteOrder":null,"title":"なみだうた","composer":"信長貴富","duration":"1:30","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/16MGppab4SlPAvAPIfn_-ZKAPALrDiwrS?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":"https://www.youtube.com/watch?v=bpK0B5zsqP0&list=RDbpK0B5zsqP0&start_radio=1"},
  {"id":"rep_138","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Ave Regina caelorum II","composer":"Dubra","duration":"2:30","performanceHistory":"2026冬 埼玉芸総（関東）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=LuPV-H59j4Q&list=RDLuPV-H59j4Q&start_radio=1"},
  {"id":"rep_139","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"Salve Regina","composer":"Elberdin","duration":"3:20","performanceHistory":"2026冬 浦和第一（銀）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=YjpSApHMUVE&list=RDYjpSApHMUVE&start_radio=1"},
  {"id":"rep_140","usage":"アンサンブル/コンクール","voicing":"女声","suiteName":"","suiteOrder":null,"title":"COSY CAT NAP","composer":"コチャール","duration":"1:50","performanceHistory":"2026冬 松伏（金）","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=NIRFr10L_ms&list=RDNIRFr10L_ms&start_radio=1"},
  {"id":"rep_141","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"Libera me","composer":"バールドシュ","duration":"3:50","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://youtu.be/60MLuQ05Tk0?si=Q1Gh-ocPPA0WrsnG"},
  {"id":"rep_142","usage":"アンサンブル","voicing":"重唱","suiteName":"うたうたう","suiteOrder":null,"title":"空の端っこ","composer":"信長貴富","duration":"","performanceHistory":"2027 5期成人演奏会","note":"","folderUrl":"https://drive.google.com/drive/folders/16qhPqj6b5RP2JtfuEncUuhXK_WYfA3ng?usp=drive_link","sheetStatus":"drive","practiceAudio":"","referenceUrl":""},
  {"id":"rep_143","usage":"","voicing":"混声","suiteName":"","suiteOrder":null,"title":"アポロンの竪琴","composer":"松本望","duration":"5:10","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=0Di07xbxptI&list=RD7O7t41gxgV0&index=2"},
  {"id":"rep_144","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"立原道造の詩による小さなレクイエム","suiteOrder":null,"title":"子守唄","composer":"","duration":"3:30","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=Yfh9FR6DKaI&list=RDum34i9mVxyA&index=10"},
  {"id":"rep_145","usage":"アンサンブル/コンクール","voicing":"混声","suiteName":"混声合唱のための「レクイエム」―人麻呂と古代歌謡、ミサ典礼文による―","suiteOrder":3,"title":"相聞","composer":"千原英喜","duration":"5:30","performanceHistory":"","note":"","folderUrl":"","sheetStatus":"","practiceAudio":"","referenceUrl":"https://www.youtube.com/watch?v=76zDt2J3uNQ&list=RDKtNWgsReBO4&index=2"},
  {"id":"rep_146","usage":"アンサンブル","voicing":"女声","suiteName":"","suiteOrder":null,"title":"ぜんぶ","composer":"相澤直人","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/1yYzt1wSflcXHwh7f3h1ic-t1UsjIoZQ6?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":""},
  {"id":"rep_147","usage":"アンサンブル","voicing":"男声","suiteName":"","suiteOrder":null,"title":"ぜんぶ","composer":"相澤直人","duration":"","performanceHistory":"","note":"","folderUrl":"https://drive.google.com/drive/folders/15S15JdArUrsDZOoIWXlTtfh1Fq0ionwI?usp=drive_link","sheetStatus":"drive","practiceAudio":"〇","referenceUrl":""}
];

// ----------------------------------------------------------------------------
// 2. 用途・編成・時間・メディアURL解析ヘルパー
// ----------------------------------------------------------------------------

const REPERTOIRE_USAGE_FILTERS = [
  { id: 'all',          label: 'すべて' },
  { id: 'contest_star', label: '⭐ コンクール〇' },
  { id: 'contest_any',  label: '🏆 コンクール系' },
  { id: 'ensemble',     label: '🎶 アンサンブル' },
  { id: 'concert',      label: '🎤 演奏会' },
  { id: 'favorite',     label: '💚 愛唱歌' },
  { id: 'hard',         label: '🔥 難曲' },
  { id: 'hold',         label: '🔺 △・保留' },
  { id: 'unclassified', label: '📂 未分類' }
];

const REPERTOIRE_VOICING_FILTERS = [
  { id: 'all',  label: '編成すべて' },
  { id: '混声', label: '混声' },
  { id: '女声', label: '女声' },
  { id: '男声', label: '男声' },
  { id: '重唱', label: '重唱' }
];

const REPERTOIRE_ACCOMP_FILTERS = [
  { id: 'all',      label: '伴奏すべて' },
  { id: 'acapella', label: '🎤 無伴奏' },
  { id: 'piano',    label: '🎹 ピアノあり' }
];

const REPERTOIRE_USAGE_PRESETS = [
  'コンクール〇',
  'コンクール',
  'アンサンブル/コンクール',
  'アンサンブル',
  '演奏会',
  '愛唱歌',
  '難曲',
  '△'
];

const REPERTOIRE_VOICING_PRESETS = [
  '混声',
  '女声',
  '男声',
  '重唱'
];

function getUsageBadgeMeta(usageRaw) {
  const u = String(usageRaw || '').trim();
  if (!u) return { label: '未分類', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  if (u === 'コンクール〇' || u.includes('〇')) {
    return { label: `⭐ ${u}`, cls: 'bg-amber-100 text-amber-950 border-amber-300' };
  }
  if (u.includes('アンサンブル') && u.includes('コンクール')) {
    return { label: `🎶🏆 ${u}`, cls: 'bg-indigo-50 text-indigo-900 border-indigo-200' };
  }
  if (u.includes('コンクール')) {
    return { label: `🏆 ${u}`, cls: 'bg-indigo-100 text-indigo-950 border-indigo-300' };
  }
  if (u.includes('アンサンブル')) {
    return { label: `🎶 ${u}`, cls: 'bg-teal-50 text-teal-900 border-teal-200' };
  }
  if (u.includes('演奏会')) {
    return { label: `🎤 ${u}`, cls: 'bg-violet-50 text-violet-900 border-violet-200' };
  }
  if (u.includes('愛唱歌')) {
    return { label: `💚 ${u}`, cls: 'bg-emerald-50 text-emerald-900 border-emerald-200' };
  }
  if (u.includes('難曲')) {
    return { label: `🔥 ${u}`, cls: 'bg-rose-50 text-rose-900 border-rose-200' };
  }
  if (u === '△') {
    return { label: '🔺 △（保留）', cls: 'bg-slate-200 text-slate-700 border-slate-300' };
  }
  return { label: u, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
}

function getVoicingBadgeMeta(voicingRaw) {
  const v = String(voicingRaw || '').trim();
  if (!v) return null;
  if (v.includes('混声')) {
    return { label: '混声版', shortLabel: '混声', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
  }
  if (v.includes('女声')) {
    return { label: '女声版', shortLabel: '女声', cls: 'bg-rose-50 text-rose-800 border-rose-200' };
  }
  if (v.includes('男声')) {
    return { label: '男声版', shortLabel: '男声', cls: 'bg-sky-50 text-sky-900 border-sky-200' };
  }
  if (v.includes('重唱')) {
    return { label: '重唱版', shortLabel: '重唱', cls: 'bg-teal-50 text-teal-900 border-teal-200' };
  }
  return { label: v, shortLabel: v, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
}

function getAccompBadgeMeta(accompaniment, voicingRaw) {
  const acc = String(accompaniment || '').trim();
  const v = String(voicingRaw || '').trim();
  if (acc === 'piano' || (!acc && /ピアノ|piano/i.test(v))) {
    return { label: '🎹 ピアノ', shortLabel: '🎹ピアノ', cls: 'bg-amber-50 text-amber-900 border-amber-200' };
  }
  if (acc === 'acapella') {
    return { label: '無伴奏', shortLabel: '無伴奏', cls: 'bg-slate-50 text-slate-600 border-slate-200' };
  }
  return null;
}

function findSiblingVoicingRepertoireItems(item, allItems) {
  if (!item || !item.title || !Array.isArray(allItems)) return [];
  const targetTitleKey = normalizeTitleKey(item.title);
  if (!targetTitleKey) return [];
  return allItems.filter(other => {
    if (!other || other.id === item.id || !other.title) return false;
    if (normalizeTitleKey(other.title) !== targetTitleKey) return false;
    if (!areComposersCompatible(item.composer, other.composer)) return false;
    return true;
  });
}

function matchRepertoireUsageFilter(item, filterId) {
  const u = String(item?.usage || '').trim();
  switch (filterId) {
    case 'all': return true;
    case 'contest_star': return u === 'コンクール〇' || (u.includes('コンクール') && u.includes('〇'));
    case 'contest_any':  return u.includes('コンクール');
    case 'ensemble':     return u.includes('アンサンブル');
    case 'concert':      return u.includes('演奏会');
    case 'favorite':     return u.includes('愛唱歌');
    case 'hard':         return u.includes('難曲');
    case 'hold':         return u === '△';
    case 'unclassified': return !u;
    default:             return true;
  }
}

function matchRepertoireVoicingFilter(item, voicingFilter) {
  if (!voicingFilter || voicingFilter === 'all') return true;
  const v = String(item?.voicing || '');
  return v.includes(voicingFilter);
}

function matchRepertoireAccompFilter(item, accompFilter) {
  if (!accompFilter || accompFilter === 'all') return true;
  const acc = String(item?.accompaniment ?? splitRepVoicingAccomp(item?.voicing, '').accompaniment);
  if (accompFilter === 'piano') return acc === 'piano';
  if (accompFilter === 'acapella') return acc === 'acapella';
  return true;
}

function hasRepertoireSheet(item) {
  return Boolean(item?.folderUrl || item?.sheetStatus === 'drive' || item?.sheetStatus === 'available');
}

function hasRepertoirePracticeAudio(item) {
  const pa = String(item?.practiceAudio || '').trim();
  return Boolean(pa && pa !== 'なし' && pa !== '×');
}

/**
 * 書庫レコードが持つ全参考音源リスト（メイン referenceUrl ＋ extraReferences）を正規化して返す
 */
function getRepertoireAllReferences(item) {
  if (!item) return [];
  const out = [];
  const seenUrls = new Set();
  const mainUrl = String(item.referenceUrl || '').trim();
  if (mainUrl && /^https?:\/\//i.test(mainUrl)) {
    const media = parseRepertoireRefMedia(mainUrl);
    if (media.kind !== 'none' && media.openUrl) {
      seenUrls.add(mainUrl);
      out.push({
        key: item.id,
        id: 'main',
        label: String(item.referenceLabel || '').trim() || media.label || '▶️ 参考音源',
        url: mainUrl,
        media
      });
    }
  }
  if (Array.isArray(item.extraReferences)) {
    item.extraReferences.forEach((ex, idx) => {
      const u = String(ex?.url || '').trim();
      if (!u || !/^https?:\/\//i.test(u) || seenUrls.has(u)) return;
      const media = parseRepertoireRefMedia(u);
      if (media.kind === 'none' || !media.openUrl) return;
      seenUrls.add(u);
      const rid = String(ex?.id || `ex_${idx + 1}`);
      out.push({
        key: `${item.id}__${rid}`,
        id: rid,
        label: String(ex?.label || '').trim() || media.label || `▶️ 参考音源 ${out.length + 1}`,
        url: u,
        media
      });
    });
  }
  return out;
}

function parseRepertoireDurationSec(durStr) {
  const s = String(durStr || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\s*[:：分]\s*(\d{1,2})/);
  if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  const onlyMin = s.match(/^(\d{1,2})\s*分$/);
  if (onlyMin) return parseInt(onlyMin[1], 10) * 60;
  return null;
}

/**
 * YouTube秒数指定（?t=436 / &t=2m15s / &start=169）やGoogleドライブに対応した参考音源パーサー
 */
function parseRepertoireRefMedia(rawUrl) {
  const parsed = typeof parseChoirMediaUrl === 'function' ? parseChoirMediaUrl(rawUrl) : null;
  if (!parsed || !parsed.valid) {
    return { kind: 'none', label: '', embedUrl: '', openUrl: '', startSec: 0 };
  }
  if (parsed.provider === 'youtube') {
    const startSec = parsed.startSec || 0;
    const startLabel = startSec > 0
      ? `（${Math.floor(startSec / 60)}:${String(startSec % 60).padStart(2, '0')}〜）`
      : '';
    return {
      kind: 'iframe',
      provider: 'youtube',
      label: `▶️ YouTube参考音源${startLabel}`,
      embedUrl: parsed.embedUrl,
      openUrl: parsed.openUrl,
      startSec
    };
  }
  if (parsed.provider === 'youtube_playlist') {
    return { kind: 'iframe', provider: 'youtube', label: '▶️ YouTube再生リスト', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl, startSec: 0 };
  }
  if (parsed.provider === 'drive') {
    return { kind: 'iframe', provider: 'drive', label: '📁 Drive音源・動画', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl, startSec: 0 };
  }
  if (parsed.provider === 'direct_audio') {
    return { kind: 'audio', provider: 'direct_audio', label: '🎵 参考音源ファイル', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl, startSec: 0 };
  }
  if (parsed.provider === 'direct_video') {
    return { kind: 'video', provider: 'direct_video', label: '🎬 参考動画ファイル', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl, startSec: 0 };
  }
  return { kind: 'link', provider: 'web', label: '🔗 参考リンク', embedUrl: '', openUrl: parsed.openUrl, startSec: 0 };
}

/**
 * ローマ数字（Ⅰ〜Ⅹ / I〜X）や算用数字を曲順数値へ変換する
 */
function parseRomanOrArabicOrder(token) {
  const s = String(token || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const romanMap = {
    'Ⅰ': 1, 'Ⅱ': 2, 'Ⅲ': 3, 'Ⅳ': 4, 'Ⅴ': 5, 'Ⅵ': 6, 'Ⅶ': 7, 'Ⅷ': 8, 'Ⅸ': 9, 'Ⅹ': 10,
    'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10
  };
  return romanMap[s.toUpperCase()] || romanMap[s] || null;
}

/**
 * 曲名文字列から組曲名・曲順・純粋な曲名を抽出する（既知の特殊表記にも対応）
 */
function extractRepertoireSuiteFromTitle(rawTitle) {
  const original = String(rawTitle || '').trim();
  if (!original) return { title: '', suiteName: '', suiteOrder: null };

  let cleanTitle = original;
  let suiteName = '';
  let suiteOrder = null;

  // 先頭の曲番（例：「Ⅳ 花と画家...」「Ⅰ.はる...」「1. ...」）を抽出
  const leadMatch = cleanTitle.match(/^(?:([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|\d+)[\.\s．・]+|((?:X|IX|IV|VI{0,3}|I{1,3}))[\.．・]\s*)(.+)$/);
  if (leadMatch) {
    const ord = parseRomanOrArabicOrder(leadMatch[1] || leadMatch[2]);
    if (ord) {
      suiteOrder = ord;
      cleanTitle = leadMatch[3].trim();
    }
  }

  // 末尾の組曲表記（例：「（「そのあと」より）」「「こいうた」より」「（なみだうた）」「「二つの理由」」）
  const parenQuote = cleanTitle.match(/^(.+?)\s*[（(]\s*[「『]([^」』]+)[」』]\s*(?:より)?\s*[）)]$/);
  const quoteMore = cleanTitle.match(/^([^「『]+?)\s*[「『]([^」』]+)[」』]\s*(?:より)?$/);
  const plainMore = cleanTitle.match(/^(.+?)\s+([^\s]+)\s*より$/);
  const parenPlain = cleanTitle.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
  const headQuote = cleanTitle.match(/^[「『]([^」』]+)[」』]\s*(.+)$/);

  if (parenQuote) {
    cleanTitle = parenQuote[1].trim();
    suiteName = parenQuote[2].trim().replace(/より$/, '').trim();
  } else if (quoteMore && !cleanTitle.includes('/') && !/(?:のための|組曲|曲集|合唱)$/.test(quoteMore[1].trim())) {
    cleanTitle = quoteMore[1].trim();
    suiteName = quoteMore[2].trim().replace(/より$/, '').trim();
  } else if (plainMore) {
    cleanTitle = plainMore[1].trim();
    suiteName = plainMore[2].trim();
  } else if (parenPlain && !/^(全曲|混声|女声|男声|同声|重唱|(?:混声|女声|男声|同声)[0-9０-９]+部|無伴奏|抜粋|ピアノ|アカペラ|ショート版|短縮版|一部あり|原調|移調|日本語版|原語版|ラテン語|英語版|編曲|再|全国.*|関東.*)$/.test(parenPlain[2].trim())) {
    cleanTitle = parenPlain[1].trim();
    suiteName = parenPlain[2].trim().replace(/より$/, '').trim();
  } else if (headQuote && !headQuote[2].includes('/')) {
    cleanTitle = headQuote[1].trim();
    suiteName = headQuote[2].trim().replace(/より$/, '').trim();
  }

  // 曲番だけ付いたケースで組曲表記が無い場合は元の曲名を維持（ただし既知の単独抽出は別処理）
  if (!suiteName) {
    return { title: original, suiteName: '', suiteOrder: null };
  }
  return { title: cleanTitle || original, suiteName, suiteOrder };
}

/**
 * 備考テキストから「演奏・コンクール実績行」と「曲の特徴・選曲所感」を分離する
 */
function splitRepertoireNoteAndHistory(rawNote) {
  const lines = String(rawNote || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const hist = [];
  const keep = [];
  lines.forEach(line => {
    const t = line.trim();
    if (!t) return;
    const isHist = (
      /^(19|20)\d{2}/.test(t) ||
      /(19|20)\d{2}.*(関東|全国|大会|コンクール|アンコン|高文連|Nコン|定演|卒演|演奏会|校外|総体|春|夏|冬|銀|金|銅)/.test(t) ||
      /^(弥栄|〇〇高校|合唱部).*(定演|卒演|姉妹校|校外|アンコン|高文連|演奏会|交流)/.test(t) ||
      /課題曲$/.test(t)
    );
    if (isHist) hist.push(t);
    else keep.push(t);
  });
  return {
    performanceHistory: hist.join('\n'),
    note: keep.join('\n')
  };
}

function getAllRepertoireSuiteNames(items) {
  const counts = new Map();
  (Array.isArray(items) ? items : []).forEach(it => {
    const sn = String(it?.suiteName || '').trim();
    if (!sn) return;
    counts.set(sn, (counts.get(sn) || 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], 'ja'))
    .map(([name, count]) => ({ name, count }));
}

/**
 * 書庫の曲データから「🎼 曲・マイルストーン」登録用の初期値（曲名・組曲名・曲順・編成パート・伴奏）を推定する
 */
function inferSongPrefillFromRepertoire(rep) {
  const rawTitle = String(rep?.title || '').trim();
  const explicitSuite = String(rep?.suiteName || '').trim();
  const explicitOrder = Number(rep?.suiteOrder) > 0 ? Math.trunc(Number(rep.suiteOrder)) : null;
  const extracted = (!explicitSuite && rawTitle)
    ? extractRepertoireSuiteFromTitle(rawTitle)
    : { title: rawTitle, suiteName: explicitSuite, suiteOrder: explicitOrder };

  const cleanTitle = explicitSuite ? rawTitle : extracted.title;
  const suiteName = explicitSuite || extracted.suiteName;
  const suiteOrder = explicitOrder || extracted.suiteOrder;

  const v = String(rep?.voicing || '');
  let parts = ['ソプラノ', 'アルト', 'テノール', 'バス'];
  if (v.includes('女声') && !v.includes('混声')) {
    parts = ['ソプラノ1', 'ソプラノ2', 'アルト'];
  } else if (v.includes('男声') && !v.includes('混声')) {
    parts = ['テノール1', 'テノール2', 'バリトン', 'バス'];
  }

  const accompaniment = rep?.accompaniment === 'piano' || rep?.accompaniment === 'acapella'
    ? rep.accompaniment
    : splitRepVoicingAccomp(v, '').accompaniment;

  const folderRaw = String(rep?.folderUrl || '').trim();
  const refRaw = String(rep?.referenceUrl || '').trim();

  return {
    repertoireId: String(rep?.id || '').trim(),
    title: cleanTitle || rawTitle,
    composer: String(rep?.composer || '').trim(),
    suiteName,
    suiteOrder,
    parts,
    accompaniment,
    folderUrl: /^https?:\/\//i.test(folderRaw) ? folderRaw : '',
    referenceUrl: /^https?:\/\//i.test(refRaw) ? refRaw : ''
  };
}

/**
 * 曲の使用パート配列と伴奏形態から楽曲DB用の編成文字列（例：「混声、ピアノ」「女声」）を推定する
 */
function inferRepertoireVoicingFromSong(parts, accompaniment) {
  const pts = Array.isArray(parts) ? parts.join(' ') : '';
  const hasMale = /テノール|バリトン|バス/.test(pts);
  const hasFemale = /ソプラノ|メゾ|アルト/.test(pts);
  const base = (hasFemale && !hasMale) ? '女声' : ((hasMale && !hasFemale) ? '男声' : '混声');
  return base;
}

/**
 * 手入力で追加・編集された曲を楽曲データベース（repertoire_items）へ重複防止つきで登録または既存曲と紐づける
 */
async function upsertOrLinkSongToRepertoire(payload = {}) {
  const rawTitle = String(payload.title || '').trim();
  if (!rawTitle) return null;
  let mode = 'linked';
  let resolvedItem = null;
  const composer = String(payload.composer || '').trim();
  const cleanComposer = composer === '未設定' ? '' : composer;
  const lyricist = String(payload.lyricist || '').trim();
  const suiteName = String(payload.suiteName || '').trim();
  const suiteOrder = Number(payload.suiteOrder) > 0 ? Number(payload.suiteOrder) : null;
  const accompaniment = String(payload.accompaniment || '').trim();
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  const folderUrl = /^https?:\/\//i.test(String(payload.folderUrl || '').trim()) ? String(payload.folderUrl).trim() : '';
  const referenceUrl = /^https?:\/\//i.test(String(payload.referenceUrl || '').trim()) ? String(payload.referenceUrl).trim() : '';

  const voicing = inferRepertoireVoicingFromSong(parts, accompaniment);
  const repAcc = accompaniment === 'piano' ? 'piano' : (accompaniment === 'acapella' ? 'acapella' : '');
  const baseVoicing = voicing;
  const titleKey = normalizeTitleKey(rawTitle);
  const suiteKey = normalizeTitleKey(suiteName);

  if (!db.songDatabaseInitialized && typeof fetchAndCacheRepertoireFromSupabase === 'function') {
    const ok = await fetchAndCacheRepertoireFromSupabase();
    if (!ok || !db.songDatabaseInitialized) {
      throw new Error('書庫データを取得できなかったため紐づけ保存をスキップしました');
    }
  }
  const cur = Array.isArray(db.songDatabase) ? db.songDatabase : [];
  const matchIdx = cur.findIndex(rep => {
    const { inferred, fullKey, shortKey } = getCachedRepertoireComputed(rep);
    const nameHit = (fullKey && fullKey === titleKey) || (shortKey && shortKey === titleKey);
    if (!nameHit) return false;
    const repSuite = String(rep.suiteName || inferred.suiteName || '').trim();
    if (suiteKey && repSuite && normalizeTitleKey(repSuite) !== suiteKey) return false;
    if (!areComposersCompatible(rep.composer, cleanComposer)) return false;
    const rv = String(rep.voicing || '').trim();
    if (rv && baseVoicing && !rv.includes(baseVoicing)) return false;
    return true;
  });

  if (matchIdx >= 0) {
    const prev = cur[matchIdx];
    const next = {
      ...prev,
      composer: prev.composer || cleanComposer,
      voicing: prev.voicing || voicing,
      accompaniment: prev.accompaniment || repAcc,
      suiteName: prev.suiteName || suiteName,
      suiteOrder: prev.suiteOrder || suiteOrder,
      folderUrl: prev.folderUrl || folderUrl,
      sheetStatus: (prev.folderUrl || folderUrl) ? 'drive' : prev.sheetStatus,
      referenceUrl: prev.referenceUrl || referenceUrl
    };
    const changed = JSON.stringify(prev) !== JSON.stringify(next);
    mode = changed ? 'updated' : 'linked';
    resolvedItem = changed && typeof upsertSingleRepertoireItemInSupabase === 'function'
      ? await upsertSingleRepertoireItemInSupabase(next, { prepend: false })
      : next;
    return resolvedItem ? { item: resolvedItem, mode } : null;
  }

  const newEntry = {
    id: genId('rep'),
    usage: '',
    voicing,
    accompaniment: repAcc,
    suiteName,
    suiteOrder,
    title: rawTitle,
    composer: cleanComposer,
    duration: '',
    performanceHistory: '',
    note: lyricist ? `作詩：${lyricist}` : '',
    folderUrl,
    sheetStatus: folderUrl ? 'drive' : '',
    practiceAudio: '',
    referenceUrl,
    referenceLabel: '',
    extraReferences: []
  };
  mode = 'added';
  resolvedItem = typeof upsertSingleRepertoireItemInSupabase === 'function'
    ? await upsertSingleRepertoireItemInSupabase(newEntry, { prepend: true })
    : newEntry;
  if (typeof upsertSingleRepertoireItemInSupabase !== 'function') {
    await mutateSongDatabaseInSupabase(list => [newEntry, ...list]);
  }

  return resolvedItem ? { item: resolvedItem, mode } : null;
}

const repComputedWeakCache = typeof WeakMap === 'function' ? new WeakMap() : null;

function normalizeTitleKey(t) {
  if (typeof normalizeSongTitleKey === 'function') return normalizeSongTitleKey(t);
  return String(t || '')
    .toLowerCase()
    .replace(/[\s　・．.、,「」『』（）()\-〜~]/g, '');
}

/**
 * 書庫レコードの正規表現推定結果・正規化タイトルキー・検索文字列をメモ化してO(1)で再利用する
 */
function getCachedRepertoireComputed(rep) {
  if (!rep || typeof rep !== 'object') {
    return { inferred: { title: '', suiteName: '', suiteOrder: null, parts: [], accompaniment: '' }, fullKey: '', shortKey: '', hay: '' };
  }
  const extraLabels = Array.isArray(rep.extraReferences) ? rep.extraReferences.map(r => r?.label || '').join(' ') : '';
  const sig = `${rep.title || ''}|${rep.suiteName || ''}|${rep.suiteOrder || ''}|${rep.voicing || ''}|${rep.composer || ''}|${rep.usage || ''}|${rep.duration || ''}|${rep.performanceHistory || ''}|${rep.note || ''}|${rep.practiceAudio || ''}|${rep.referenceLabel || ''}|${extraLabels}`;
  if (repComputedWeakCache) {
    const hit = repComputedWeakCache.get(rep);
    if (hit && hit.sig === sig) return hit;
  }
  const inferred = inferSongPrefillFromRepertoire(rep);
  const fullKey = normalizeTitleKey(rep.title);
  const shortKey = normalizeTitleKey(inferred.title);
  const hay = `${rep.title || ''} ${rep.suiteName || ''} ${rep.composer || ''} ${rep.usage || ''} ${rep.voicing || ''} ${rep.duration || ''} ${rep.performanceHistory || ''} ${rep.note || ''} ${rep.practiceAudio || ''} ${rep.referenceLabel || ''} ${extraLabels}`.toLowerCase();
  const computed = { sig, inferred, fullKey, shortKey, hay };
  if (repComputedWeakCache) repComputedWeakCache.set(rep, computed);
  return computed;
}

function buildSongTitleLookupMap(pool) {
  const mp = new Map();
  mp._byRepId = new Map();
  if (!Array.isArray(pool)) return mp;
  pool.forEach(s => {
    if (!s) return;
    const repId = typeof getSongAttrs === 'function' ? String(getSongAttrs(s.id).repertoireId || '').trim() : '';
    if (repId && !mp._byRepId.has(repId)) {
      mp._byRepId.set(repId, s);
    }
    const sk = normalizeTitleKey(s.title);
    if (!sk) return;
    if (!mp.has(sk)) mp.set(sk, []);
    mp.get(sk).push(s);
  });
  return mp;
}

function normalizeComposerCompareKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\s　・,，.．/／()（）「」『』\-ー〜~]+/g, '')
    .trim();
}

function areComposersCompatible(compA, compB) {
  const a = normalizeComposerCompareKey(compA);
  const b = normalizeComposerCompareKey(compB);
  if (!a || !b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

function findPracticeSongFromLookup(rep, lookupMap) {
  if (!rep || !lookupMap) return null;
  if (rep.id && lookupMap._byRepId && lookupMap._byRepId.has(rep.id)) {
    return lookupMap._byRepId.get(rep.id);
  }
  if (!rep.title || lookupMap.size === 0) return null;
  const allRepIds = new Set((typeof getSongDatabaseList === 'function' ? getSongDatabaseList() : []).map(r => r && r.id).filter(Boolean));
  const { fullKey, shortKey } = getCachedRepertoireComputed(rep);
  const c1 = fullKey ? (lookupMap.get(fullKey) || []) : [];
  const c2 = (shortKey && shortKey !== fullKey) ? (lookupMap.get(shortKey) || []) : [];
  const rawCandidates = c1.length && c2.length ? [...new Set([...c1, ...c2])] : (c1.length ? c1 : c2);
  const candidates = rawCandidates.filter(s => {
    const sRepId = typeof getSongAttrs === 'function' ? String(getSongAttrs(s.id).repertoireId || '').trim() : '';
    // 既存の repertoireId が書庫から消えて孤児化している場合はタイトル＋作曲者フォールバックを許可
    if (sRepId && allRepIds.has(sRepId) && sRepId !== rep.id) return false;
    // 同名異曲（虹、Ave Maria等）の誤紐づけを防ぐため双方に作曲者がある場合は一致性を確認
    if (!areComposersCompatible(rep.composer, s.composer)) return false;
    return true;
  });
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];

  const repVoicing = String(rep.voicing || '');
  const matchedByVoicing = candidates.find(s => {
    const pts = getSongParts(s).join(' ');
    const hasMale = /テノール|バリトン|バス/.test(pts);
    const hasFemale = /ソプラノ|メゾ|アルト/.test(pts);
    if (repVoicing.includes('女声') && !repVoicing.includes('混声')) return hasFemale && !hasMale;
    if (repVoicing.includes('男声') && !repVoicing.includes('混声')) return hasMale && !hasFemale;
    if (repVoicing.includes('混声')) return hasFemale && hasMale;
    return true;
  });
  return matchedByVoicing || candidates[0];
}

function findPracticeSongFromPool(rep, pool) {
  if (!Array.isArray(pool) || !pool.length || !rep?.title) return null;
  return findPracticeSongFromLookup(rep, buildSongTitleLookupMap(pool));
}

/**
 * 書庫アイテムに対応する「現在練習中の曲（getActiveSongs）」があれば返す
 */
function findActivePracticeSongForRepertoire(rep) {
  const active = typeof getActiveSongs === 'function' ? getActiveSongs() : [];
  return findPracticeSongFromPool(rep, active);
}

/**
 * 書庫アイテムに対応する「過去に取り組んだ曲（getArchivedSongs）」があれば返す
 */
function findArchivedPracticeSongForRepertoire(rep) {
  const archived = typeof getArchivedSongs === 'function'
    ? getArchivedSongs()
    : (db.songs || []).filter(s => s.active === false);
  return findPracticeSongFromPool(rep, archived);
}

/**
 * 逆に「🎼 曲・マイルストーン」の選択曲に対応するデジタル書庫レコード一覧を返す
 */
function findRepertoireEntriesForSong(song) {
  if (!song) return [];
  const list = typeof getSongDatabaseList === 'function' ? getSongDatabaseList() : [];
  const attrs = typeof getSongAttrs === 'function' ? getSongAttrs(song.id) : {};
  const explicitRepId = String(attrs.repertoireId || '').trim();
  if (explicitRepId) {
    const exact = list.find(rep => rep && rep.id === explicitRepId);
    if (exact) return [exact];
  }
  if (!song.title) return [];
  const sk = normalizeTitleKey(song.title);
  if (!sk) return [];
  const suiteName = attrs.suiteName || '';
  const suiteKey = normalizeTitleKey(suiteName);
  const pts = getSongParts(song).join(' ');
  const hasMale = /テノール|バリトン|バス/.test(pts);
  const hasFemale = /ソプラノ|メゾ|アルト/.test(pts);

  const hits = list.filter(rep => {
    const { inferred: inf, fullKey: fullK, shortKey: shortK } = getCachedRepertoireComputed(rep);
    if (fullK === sk || (shortK && shortK === sk)) {
      if (suiteKey && inf.suiteName && normalizeTitleKey(inf.suiteName) !== suiteKey) return false;
      if (!areComposersCompatible(song.composer, rep.composer || inf.composer)) return false;
      return true;
    }
    return false;
  });

  // 編成が一致するものを先頭へソート
  return hits.sort((a, b) => {
    const score = item => {
      const v = String(item.voicing || '');
      if (hasFemale && !hasMale && v.includes('女声')) return 2;
      if (hasMale && !hasFemale && v.includes('男声')) return 2;
      if (hasFemale && hasMale && v.includes('混声')) return 2;
      return (item.folderUrl || item.referenceUrl) ? 1 : 0;
    };
    return score(b) - score(a);
  });
}

// ----------------------------------------------------------------------------
// 3. 検索・フィルタリング・並び替えロジック
// ----------------------------------------------------------------------------

function filterAndSortRepertoire(allItems) {
  const usageF = ui.repUsage || 'all';
  const voicingF = ui.repVoicing || 'all';
  const accompF = ui.repAccomp || 'all';
  const suiteF = (ui.repSuite || '').trim();
  const compF = (ui.repComposer || '').trim();
  const onlySheet = Boolean(ui.repOnlySheet);
  const onlyPrac = Boolean(ui.repOnlyPracticeAudio);
  const onlyRef = Boolean(ui.repOnlyRefAudio);
  const sortMode = ui.repSort || 'default';
  const q = (ui.repQuery || '').trim().toLowerCase();

  const filtered = allItems.filter(it => {
    if (!matchRepertoireUsageFilter(it, usageF)) return false;
    if (!matchRepertoireVoicingFilter(it, voicingF)) return false;
    if (!matchRepertoireAccompFilter(it, accompF)) return false;
    if (suiteF && String(it.suiteName || '').trim() !== suiteF) return false;
    if (compF && String(it.composer || '').trim() !== compF) return false;
    if (onlySheet && !hasRepertoireSheet(it)) return false;
    if (onlyPrac && !hasRepertoirePracticeAudio(it)) return false;
    if (onlyRef && getRepertoireAllReferences(it).length === 0) return false;

    if (q) {
      const { hay } = getCachedRepertoireComputed(it);
      // スペース区切りの複数キーワードAND検索に対応
      const words = q.split(/[\s　]+/).filter(Boolean);
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });

  if (sortMode === 'suite') {
    return [...filtered].sort((a, b) => {
      const sa = String(a.suiteName || '').trim();
      const sb = String(b.suiteName || '').trim();
      if (sa && !sb) return -1;
      if (!sa && sb) return 1;
      if (sa !== sb) return sa.localeCompare(sb, 'ja');
      const oa = Number(a.suiteOrder) > 0 ? Number(a.suiteOrder) : 9999;
      const ob = Number(b.suiteOrder) > 0 ? Number(b.suiteOrder) : 9999;
      if (oa !== ob) return oa - ob;
      return String(a.title || '').localeCompare(String(b.title || ''), 'ja');
    });
  }
  if (sortMode === 'title') {
    return [...filtered].sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ja'));
  }
  if (sortMode === 'composer') {
    return [...filtered].sort((a, b) => {
      const ca = String(a.composer || '').trim();
      const cb = String(b.composer || '').trim();
      if (ca && !cb) return -1;
      if (!ca && cb) return 1;
      if (ca !== cb) return ca.localeCompare(cb, 'ja');
      return String(a.title || '').localeCompare(String(b.title || ''), 'ja');
    });
  }
  if (sortMode === 'dur_asc' || sortMode === 'dur_desc') {
    return [...filtered].sort((a, b) => {
      const da = parseRepertoireDurationSec(a.duration);
      const dbSec = parseRepertoireDurationSec(b.duration);
      if (da === null && dbSec === null) return 0;
      if (da === null) return 1;
      if (dbSec === null) return -1;
      return sortMode === 'dur_asc' ? (da - dbSec) : (dbSec - da);
    });
  }
  return filtered;
}

// ----------------------------------------------------------------------------
// 4. 画面描画：🗄️ 楽曲データベース（デジタル書庫）
// ----------------------------------------------------------------------------

function renderRepertoireMediaBoxHTML(item) {
  const refs = getRepertoireAllReferences(item);
  if (!refs.length) return '';

  return `
    <div class="space-y-1.5">
      ${refs.map(ref => {
        const media = ref.media;
        const isPlaying = ui.playingRepId === ref.key;
        const canInline = media.kind === 'iframe' || media.kind === 'audio' || media.kind === 'video';
        return `
          <div class="p-2.5 rounded-2xl bg-rose-50/40 border border-rose-200/80 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[11px] font-extrabold text-slate-800 break-words">🎧 ${esc(ref.label)}</span>
              <div class="flex items-center gap-1.5 shrink-0">
                ${canInline ? `
                  <button type="button" data-rep-play="${esc(ref.key)}"
                    class="rep-play-btn px-2.5 py-1 rounded-xl ${isPlaying ? 'bg-slate-700 text-white' : 'bg-rose-600 hover:bg-rose-700 text-white'} text-[10px] font-extrabold transition shadow-sm">
                    ${isPlaying ? '⏹️ 閉じる' : '▶️ ここで聴く'}
                  </button>
                ` : ''}
                <a href="${esc(media.openUrl)}" target="_blank" rel="noopener noreferrer"
                  class="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-indigo-700 text-[10px] font-extrabold">
                  🔗 別タブ
                </a>
              </div>
            </div>
            ${(isPlaying && media.kind === 'iframe') ? `
              <div class="aspect-video w-full rounded-xl overflow-hidden border border-slate-300 bg-black">
                <iframe src="${esc(media.embedUrl)}" class="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowfullscreen loading="lazy"></iframe>
              </div>
            ` : ''}
            ${(isPlaying && media.kind === 'video') ? `
              <video controls class="w-full max-h-64 rounded-xl bg-black" src="${esc(media.openUrl)}"></video>
            ` : ''}
            ${(isPlaying && media.kind === 'audio') ? `
              <audio controls class="w-full" src="${esc(media.openUrl)}"></audio>
            ` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function buildRepertoireLookupContext() {
  const activePool = typeof getActiveSongs === 'function' ? getActiveSongs() : [];
  const archivedPool = typeof getArchivedSongs === 'function' ? getArchivedSongs() : (db.songs || []).filter(s => s.active === false);
  const activeLookup = buildSongTitleLookupMap(activePool);
  const archivedLookup = buildSongTitleLookupMap(archivedPool);

  const eventsById = new Map((db.events || []).map(ev => [String(ev.id), ev]));
  const visibleRecByEventId = new Map(
    (db.competitionRecords || [])
      .filter(r => r && (r.visibility !== 'advisor_only' || isAdvisor()))
      .map(r => [String(r.event_id), r])
  );
  const compHistByRepId = new Map();
  const compHistByNormTitle = new Map();
  const normRepKey = s => String(s || '').toLowerCase().replace(/[\s　「」『』()（）【】・\-_]/g, '').trim();
  const registerCompHistEntry = (repId, titleText, entry) => {
    if (repId) {
      const k = String(repId);
      if (!compHistByRepId.has(k)) compHistByRepId.set(k, []);
      compHistByRepId.get(k).push(entry);
    }
    const nk = normRepKey(titleText);
    if (nk.length >= 2) {
      if (!compHistByNormTitle.has(nk)) compHistByNormTitle.set(nk, []);
      compHistByNormTitle.get(nk).push(entry);
    }
  };
  const songsById = new Map((db.songs || []).map(s => [String(s.id), s]));
  (db.competitionSongs || []).forEach(cs => {
    const ev = eventsById.get(String(cs.event_id || ''));
    if (!ev) return;
    const rec = visibleRecByEventId.get(String(ev.id)) || null;
    const linkedSong = cs.song_id ? songsById.get(String(cs.song_id)) : null;
    registerCompHistEntry(cs.repertoire_id, cs.song_title_snapshot, {
      eventId: ev.id,
      eventName: ev.name || '',
      eventDate: ev.date || '',
      categoryLabel: cs.category_label || '',
      composer: String(cs.composer_snapshot || cs.composer || linkedSong?.composer || '').trim(),
      rankText: rec ? (rec.rank_label || (rec.rank_num ? `${rec.rank_num}位` : '') || rec.award_label || '') : ''
    });
  });
  (db.events || []).forEach(ev => {
    if (!ev || !ev.id) return;
    const rec = visibleRecByEventId.get(String(ev.id)) || null;
    const rankText = rec ? (rec.rank_label || (rec.rank_num ? `${rec.rank_num}位` : '') || rec.award_label || '') : (ev.result || '');
    const pushSongObj = (s, categoryLabel = '') => {
      if (!s || !s.title) return;
      const at = typeof getSongAttrs === 'function' ? getSongAttrs(s.id) : {};
      registerCompHistEntry(at.repertoireId || '', s.title, {
        eventId: ev.id,
        eventName: ev.name || '',
        eventDate: ev.date || '',
        categoryLabel: categoryLabel || '',
        composer: String(s.composer || '').trim(),
        rankText
      });
    };
    if (typeof hasEventStages === 'function' && hasEventStages(ev) && typeof getEventStagesWithSongs === 'function') {
      getEventStagesWithSongs(ev).forEach(st => (st.songs || []).forEach(s => pushSongObj(s, st.label || '')));
    } else if (typeof getEventSongs === 'function') {
      getEventSongs(ev).forEach(s => pushSongObj(s, ''));
    }
    if (Array.isArray(ev.manualSongs)) {
      ev.manualSongs.forEach(ms => {
        if (!ms || !String(ms.title || '').trim()) return;
        registerCompHistEntry('', ms.title, {
          eventId: ev.id,
          eventName: ev.name || '',
          eventDate: ev.date || '',
          categoryLabel: String(ms.stage || '').trim(),
          composer: String(ms.composer || '').trim(),
          rankText
        });
      });
    }
  });
  const getCompHistory = item => {
    const merged = [];
    const seen = new Set();
    const pushAll = (list, checkComposer = false) => (list || []).forEach(x => {
      if (checkComposer && !areComposersCompatible(item.composer, x.composer)) return;
      const sig = `${x.eventId}::${x.categoryLabel}`;
      if (seen.has(sig)) return;
      if (!x.categoryLabel && merged.some(m => m.eventId === x.eventId)) return;
      seen.add(sig);
      merged.push(x);
    });
    pushAll(compHistByRepId.get(String(item.id)), false);
    const nk = normRepKey(item.title);
    if (nk.length >= 2) pushAll(compHistByNormTitle.get(nk), true);
    return merged.sort((a, b) => String(b.eventDate || '').localeCompare(String(a.eventDate || '')));
  };

  return { activeLookup, archivedLookup, getCompHistory };
}

function openRepertoireDetailModal(itemId) {
  const it = getSongDatabaseList().find(x => x.id === itemId);
  if (!it) return;
  const canEditRep = typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor();
  const canAdoptSong = canEditPartPlan();
  const { activeLookup, archivedLookup, getCompHistory } = buildRepertoireLookupContext();
  const practiceSong = findPracticeSongFromLookup(it, activeLookup);
  const archivedSong = !practiceSong ? findPracticeSongFromLookup(it, archivedLookup) : null;
  const hist = getCompHistory(it);
  const uBadge = getUsageBadgeMeta(it.usage);
  const vBadge = getVoicingBadgeMeta(it.voicing);
  const aBadge = getAccompBadgeMeta(it.accompaniment, it.voicing);
  const siblingVoicings = findSiblingVoicingRepertoireItems(it, getSongDatabaseList());
  const pracAudio = String(it.practiceAudio || '').trim();
  const folderHref = safeHttpUrl(it.folderUrl);
  const refs = getRepertoireAllReferences(it);
  const perfLines = String(it.performanceHistory || '').split('\n').map(l => l.trim()).filter(Boolean);

  const buildModalHTML = () => {
    const metaParts = [
      it.duration ? `⏱ ${it.duration}` : ''
    ].filter(Boolean);

    return `
      <div class="space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${vBadge ? `<span class="px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${vBadge.cls}">${esc(vBadge.label)}</span>` : ''}
              ${aBadge ? `<span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${aBadge.cls}">${esc(aBadge.label)}</span>` : ''}
              ${it.usage ? `<span class="px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${uBadge.cls}">${esc(uBadge.label)}</span>` : ''}
              ${practiceSong ? `<span class="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">練習中</span>` : (archivedSong ? `<span class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold">過去練習曲</span>` : '')}
              ${metaParts.length ? `<span class="text-[11px] font-bold text-slate-500">${esc(metaParts.join(' ・ '))}</span>` : ''}
            </div>
            ${it.suiteName ? `
              <div>
                <button type="button" data-rep-modal-suite="${esc(it.suiteName)}"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold transition">
                  📚 組曲：${esc(it.suiteName)}${it.suiteOrder ? `（第${esc(it.suiteOrder)}曲）` : ''}
                </button>
              </div>
            ` : ''}
            <h2 class="text-base font-extrabold text-slate-900 leading-snug break-words">${esc(it.title || '（曲名未設定）')}</h2>
            ${it.composer ? `
              <p class="text-xs text-slate-500">
                作曲：<button type="button" data-rep-modal-comp="${esc(it.composer)}" class="font-extrabold text-indigo-700 hover:underline">${esc(it.composer)}</button>
              </p>
            ` : '<p class="text-xs text-slate-500">作曲者未記載</p>'}
            ${siblingVoicings.length ? `
              <div class="flex items-center gap-1.5 flex-wrap pt-1">
                <span class="text-[10px] font-extrabold text-slate-500">別編成版：</span>
                ${siblingVoicings.map(sib => {
                  const sbMeta = getVoicingBadgeMeta(sib.voicing);
                  const sibLabel = sbMeta ? sbMeta.label : (sib.voicing || '別版');
                  const sibCls = sbMeta ? sbMeta.cls : 'bg-slate-100 text-slate-700 border-slate-200';
                  return `<button type="button" data-rep-open-sibling="${esc(sib.id)}" class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold hover:opacity-80 transition ${sibCls}">${esc(sibLabel)}を見る ›</button>`;
                }).join('')}
              </div>
            ` : ''}
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${(folderHref || it.sheetStatus === 'available' || it.sheetStatus === 'none' || pracAudio || refs.length) ? `
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p class="text-[11px] font-extrabold text-slate-700">📁 楽譜・音源</p>
            ${(folderHref || it.sheetStatus === 'available' || it.sheetStatus === 'none' || pracAudio) ? `
              <div class="flex items-center gap-2 flex-wrap">
                ${folderHref ? `
                  <a href="${esc(folderHref)}" target="_blank" rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold transition">
                    📁 楽譜・音源フォルダを開く ↗
                  </a>
                ` : (it.sheetStatus === 'available' ? `
                  <span class="text-xs font-bold text-emerald-800">📄 楽譜あり（部室・所蔵）</span>
                ` : (it.sheetStatus === 'none' ? `
                  <span class="text-xs font-bold text-slate-500">楽譜なし</span>
                ` : ''))}
                ${pracAudio ? `
                  <span class="text-xs font-bold text-slate-700">🎧 音取り音源：${esc(pracAudio)}</span>
                ` : ''}
              </div>
            ` : ''}
            ${renderRepertoireMediaBoxHTML(it)}
          </div>
        ` : ''}

        ${perfLines.length ? `
          <div class="space-y-1.5">
            <p class="text-[11px] font-extrabold text-amber-900">🏅 演奏・コンクール実績（${perfLines.length}件）</p>
            <ul class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-1">
              ${perfLines.map(pl => `<li class="text-xs font-bold text-amber-950 flex items-start gap-1.5"><span class="text-amber-600 shrink-0">•</span><span class="break-words">${esc(pl)}</span></li>`).join('')}
            </ul>
          </div>
        ` : ''}

        ${it.note ? `
          <div class="space-y-1">
            <p class="text-[11px] font-extrabold text-slate-700">📝 備考・選曲メモ</p>
            <p class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(it.note)}</p>
          </div>
        ` : ''}

        ${hist.length ? `
          <div class="space-y-1.5">
            <p class="text-[11px] font-extrabold text-slate-700">🏆 過去の演奏本番・大会記録（${hist.length}件）</p>
            <div class="space-y-1">
              ${hist.map(h => `
                <button type="button" data-rep-open-event="${esc(h.eventId)}"
                  class="rep-modal-ev-btn w-full px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
                  <span class="text-xs font-bold text-slate-800 truncate">
                    <span class="text-slate-500 mr-1">${esc(formatShortDate(h.eventDate))}</span>${esc(h.eventName)}${h.categoryLabel ? ` [${esc(h.categoryLabel)}]` : ''}
                  </span>
                  <span class="flex items-center gap-1.5 shrink-0">
                    ${h.rankText ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">${esc(h.rankText)}</span>` : ''}
                    <span class="text-xs font-extrabold text-indigo-600">›</span>
                  </span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <div>
            ${canEditRep ? `
              <button type="button" id="rep-modal-edit-btn"
                class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
                ✏️ 編集
              </button>
            ` : ''}
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            ${practiceSong ? `
              <button type="button" id="rep-modal-open-song-btn" data-song-id="${esc(practiceSong.id)}"
                class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition">
                🎼 練習・課題ページへ ›
              </button>
            ` : ''}
            ${archivedSong ? `
              <button type="button" id="rep-modal-open-song-btn" data-song-id="${esc(archivedSong.id)}"
                class="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold transition">
                🗂️ 過去練習履歴を見る ›
              </button>
            ` : ''}
            ${(!practiceSong && canAdoptSong) ? `
              <button type="button" id="rep-modal-adopt-btn"
                class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                ＋ ${archivedSong ? '新規の練習曲に採用' : '練習中の曲に採用'}
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  };

  const bindModalBody = body => {
    body.querySelectorAll('[data-close-modal="1"]').forEach(btn => btn.addEventListener('click', () => {
      ui.playingRepId = '';
      closeModal();
    }));
    body.querySelectorAll('.rep-play-btn').forEach(btn => btn.addEventListener('click', () => {
      const key = btn.dataset.repPlay;
      ui.playingRepId = ui.playingRepId === key ? '' : key;
      body.innerHTML = buildModalHTML();
      bindModalBody(body);
    }));
    body.querySelector('[data-rep-modal-comp]')?.addEventListener('click', e => {
      const comp = e.currentTarget.dataset.repModalComp || '';
      ui.playingRepId = '';
      ui.repComposer = comp;
      ui.repQuery = '';
      ui.repSuite = '';
      ui.repVisibleLimit = 48;
      closeModal();
      renderView();
    });
    body.querySelector('[data-rep-modal-suite]')?.addEventListener('click', e => {
      const sn = e.currentTarget.dataset.repModalSuite || '';
      ui.playingRepId = '';
      ui.repSuite = sn;
      ui.repQuery = '';
      ui.repComposer = '';
      ui.repVisibleLimit = 48;
      closeModal();
      renderView();
    });
    body.querySelectorAll('[data-rep-open-sibling]').forEach(btn => btn.addEventListener('click', () => {
      const sibId = btn.dataset.repOpenSibling || '';
      ui.playingRepId = '';
      if (sibId) openRepertoireDetailModal(sibId);
    }));
    body.querySelectorAll('.rep-modal-ev-btn').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const evId = btn.dataset.repOpenEvent || '';
      ui.playingRepId = '';
      closeModal(true);
      if (typeof jumpToEventCardInEventsTab === 'function' && evId) {
        jumpToEventCardInEventsTab(evId);
      } else {
        ui.tab = 'events';
        renderView();
      }
    }));
    body.querySelector('#rep-modal-edit-btn')?.addEventListener('click', () => {
      ui.playingRepId = '';
      openRepertoireFormModal(it);
    });
    body.querySelector('#rep-modal-open-song-btn')?.addEventListener('click', e => {
      const sid = e.currentTarget.dataset.songId || '';
      ui.playingRepId = '';
      closeModal();
      if (typeof openSongDetailTab === 'function') {
        openSongDetailTab(sid);
      } else {
        ui.selectedSongId = sid;
        ui.tab = 'songs';
        renderView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    body.querySelector('#rep-modal-adopt-btn')?.addEventListener('click', () => {
      if (!canEditPartPlan() || typeof openSongFormModal !== 'function') return;
      ui.playingRepId = '';
      const prefill = inferSongPrefillFromRepertoire(it);
      openSongFormModal(null, savedSong => {
        if (savedSong) {
          ui.selectedSongId = savedSong.id;
          ui.tab = 'songs';
          renderView();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, prefill);
    });
  };

  ui.playingRepId = '';
  openModal(buildModalHTML(), bindModalBody, {
    onClose: () => {
      ui.playingRepId = '';
    }
  });
}

function renderRepertoireResultsSectionHTML() {
  const allItems = getSongDatabaseList();
  const filtered = filterAndSortRepertoire(allItems);
  const hasAnyFilter = Boolean(
    (ui.repUsage && ui.repUsage !== 'all') ||
    (ui.repVoicing && ui.repVoicing !== 'all') ||
    (ui.repAccomp && ui.repAccomp !== 'all') ||
    ui.repSuite ||
    ui.repComposer ||
    ui.repOnlySheet ||
    ui.repOnlyPracticeAudio ||
    ui.repOnlyRefAudio ||
    (ui.repQuery && ui.repQuery.trim())
  );

  const { activeLookup, archivedLookup, getCompHistory } = buildRepertoireLookupContext();

  const limit = Math.max(48, Number(ui.repVisibleLimit) || 48);
  const shownItems = filtered.slice(0, limit);
  const remainCount = Math.max(0, filtered.length - shownItems.length);

  return `
    <div class="flex items-center justify-between gap-2 px-1 flex-wrap">
      <p class="text-[11px] font-bold text-slate-500">
        ${filtered.length}曲${filtered.length !== allItems.length ? ` / 全${allItems.length}曲` : ''}${remainCount > 0 ? `（先頭${shownItems.length}曲）` : ''}
        ${ui.repSuite ? ` <span class="font-extrabold text-violet-700">・組曲:${esc(ui.repSuite)}</span>` : ''}
        ${ui.repComposer ? ` <span class="font-extrabold text-indigo-700">・${esc(ui.repComposer)}</span>` : ''}
      </p>
      ${hasAnyFilter ? `
        <button type="button" id="rep-reset-filters" class="text-[11px] font-extrabold text-indigo-600 hover:text-indigo-800 underline">
          条件をリセット
        </button>
      ` : ''}
    </div>

    ${shownItems.length ? (() => {
      const preparedRows = shownItems.map((it, rowIdx) => {
        const vBadge = getVoicingBadgeMeta(it.voicing);
        const aBadge = getAccompBadgeMeta(it.accompaniment, it.voicing);
        const practiceSong = findPracticeSongFromLookup(it, activeLookup);
        const archivedSong = !practiceSong ? findPracticeSongFromLookup(it, archivedLookup) : null;
        const hasSheet = hasRepertoireSheet(it);
        const hasPrac = hasRepertoirePracticeAudio(it);
        const hasRef = getRepertoireAllReferences(it).length > 0;
        const histCount = getCompHistory(it).length;
        const perfCount = String(it.performanceHistory || '').split('\n').filter(l => l.trim()).length;
        const usageRaw = String(it.usage || '').trim();
        const isRecommended = usageRaw === 'コンクール〇';
        const usageTone = isRecommended
          ? 'bg-amber-50 text-amber-900 border border-amber-200'
          : 'bg-slate-100 text-slate-600';
        const metaIcons = [
          hasSheet ? '<span title="楽譜あり">📁</span>' : '',
          hasPrac ? '<span title="音取り音源あり">🎧</span>' : '',
          hasRef ? '<span title="参考音源あり">▶️</span>' : '',
          perfCount > 0 ? `<span class="text-amber-800 whitespace-nowrap" title="演奏・コンクール実績">🏅${perfCount}</span>` : '',
          histCount > 0 ? `<span class="text-amber-700 whitespace-nowrap" title="登録本番実績">🏆${histCount}</span>` : ''
        ].filter(Boolean).join('');
        return { it, rowIdx, vBadge, aBadge, practiceSong, archivedSong, usageRaw, isRecommended, usageTone, metaIcons };
      });
      return `
        <!-- PC / タブレット向けテーブル -->
        <div class="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-600">
                <th class="px-3 py-2.5">曲名 / 組曲</th>
                <th class="px-2.5 py-2.5 whitespace-nowrap">作曲者</th>
                <th class="px-2.5 py-2.5 whitespace-nowrap">編成・伴奏</th>
                <th class="px-2.5 py-2.5 whitespace-nowrap text-right">分数</th>
                <th class="px-2.5 py-2.5 whitespace-nowrap">用途</th>
                <th class="px-2.5 py-2.5 whitespace-nowrap">資料・実績</th>
                <th class="w-6 py-2.5 pr-3"></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/80 text-xs">
              ${preparedRows.map(({ it, rowIdx, vBadge, aBadge, practiceSong, archivedSong, usageRaw, isRecommended, usageTone, metaIcons }) => `
                <tr data-rep-detail="${esc(it.id)}" role="button" tabindex="0"
                  class="rep-row cursor-pointer transition hover:bg-indigo-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${isRecommended ? 'bg-amber-50/40' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white')}">
                  <td class="px-3 py-2 align-middle">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="font-extrabold text-slate-900 leading-snug break-words">${esc(it.title || '（曲名未設定）')}</span>
                      ${practiceSong ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold whitespace-nowrap">練習中</span>' : (archivedSong ? '<span class="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold whitespace-nowrap">過去曲</span>' : '')}
                    </div>
                    ${it.suiteName ? `<div class="text-[10px] font-bold text-violet-800 mt-0.5 break-words">📚 ${esc(it.suiteName)}${it.suiteOrder ? ` #${esc(it.suiteOrder)}` : ''}</div>` : ''}
                  </td>
                  <td class="px-2.5 py-2 align-middle text-[11px] font-bold text-slate-600">${it.composer ? esc(it.composer) : '<span class="text-slate-300">—</span>'}</td>
                  <td class="px-2.5 py-2 align-middle whitespace-nowrap">
                    ${(vBadge || aBadge) ? `<div class="flex items-center gap-1 flex-nowrap">${vBadge ? `<span class="inline-block px-2 py-0.5 rounded-md border text-[10px] font-extrabold whitespace-nowrap ${vBadge.cls}">${esc(vBadge.label)}</span>` : ''}${aBadge ? `<span class="inline-block px-1.5 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${aBadge.cls}">${esc(aBadge.shortLabel)}</span>` : ''}</div>` : '<span class="text-slate-300">—</span>'}
                  </td>
                  <td class="px-2.5 py-2 align-middle text-[11px] font-bold text-slate-600 whitespace-nowrap text-right tabular-nums">${it.duration ? esc(it.duration) : '<span class="text-slate-300">—</span>'}</td>
                  <td class="px-2.5 py-2 align-middle whitespace-nowrap">${usageRaw ? `<span class="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap ${usageTone}">${esc(usageRaw)}</span>` : '<span class="text-slate-300">—</span>'}</td>
                  <td class="px-2.5 py-2 align-middle whitespace-nowrap">
                    ${metaIcons ? `<div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">${metaIcons}</div>` : '<span class="text-slate-300">—</span>'}
                  </td>
                  <td class="w-6 py-2 pr-3 align-middle text-slate-400 font-extrabold text-right">›</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- モバイル向け表ライク一覧 -->
        <div class="md:hidden bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-extrabold text-slate-500">
            <span>曲名・編成版・作曲者</span>
            <span>分数・資料</span>
          </div>
          <div class="divide-y divide-slate-200/80">
            ${preparedRows.map(({ it, rowIdx, vBadge, aBadge, practiceSong, archivedSong, usageRaw, isRecommended, usageTone, metaIcons }) => `
              <div data-rep-detail="${esc(it.id)}" role="button" tabindex="0"
                class="rep-row cursor-pointer px-3 py-2.5 transition hover:bg-indigo-50/50 active:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${isRecommended ? 'bg-amber-50/40 border-l-4 border-l-amber-400' : (rowIdx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white')} space-y-1">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-xs font-extrabold text-slate-900 leading-snug break-words">${esc(it.title || '（曲名未設定）')}</span>
                      ${vBadge ? `<span class="px-1.5 py-0.5 rounded border text-[10px] font-extrabold whitespace-nowrap ${vBadge.cls}">${esc(vBadge.label)}</span>` : ''}
                      ${practiceSong ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold whitespace-nowrap">練習中</span>' : (archivedSong ? '<span class="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[9px] font-extrabold whitespace-nowrap">過去曲</span>' : '')}
                    </div>
                    ${it.suiteName ? `<div class="text-[10px] font-bold text-violet-800 truncate">📚 ${esc(it.suiteName)}${it.suiteOrder ? ` #${esc(it.suiteOrder)}` : ''}</div>` : ''}
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    ${it.duration ? `<span class="whitespace-nowrap text-[11px] font-bold text-slate-500 tabular-nums">${esc(it.duration)}</span>` : ''}
                    <span class="text-xs font-extrabold text-slate-400">›</span>
                  </div>
                </div>
                <div class="flex items-center justify-between gap-2 flex-wrap text-[10px] font-bold text-slate-500">
                  <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="truncate max-w-[160px]">${esc(it.composer || '作曲者未記載')}</span>
                    ${aBadge ? `<span class="px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${aBadge.cls}">${esc(aBadge.shortLabel)}</span>` : ''}
                    ${usageRaw ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold whitespace-nowrap ${usageTone}">${esc(usageRaw)}</span>` : ''}
                  </div>
                  ${metaIcons ? `<div class="flex items-center gap-1 text-[10px] font-bold text-slate-500 shrink-0">${metaIcons}</div>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    })() : `
      <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-1.5">
        <p class="text-xs font-extrabold text-slate-700">条件に一致する楽曲が見つかりませんでした</p>
        <p class="text-[11px] text-slate-500">キーワードや絞り込み条件を解除して探してみてください</p>
      </div>
    `}

    ${remainCount > 0 ? `
      <div class="flex items-center justify-center gap-2 pt-1 flex-wrap">
        <button type="button" id="rep-show-more-btn"
          class="px-4 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
          さらに表示（残り${remainCount}曲）
        </button>
        ${remainCount > 60 ? `
          <button type="button" id="rep-show-all-btn"
            class="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
            ＋${Math.min(100, remainCount)}曲を表示（残り${remainCount}曲）
          </button>
        ` : ''}
      </div>
    ` : ''}
  `;
}

function renderRepertoireView() {
  const allItems = getSongDatabaseList();
  const canEditRep = typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor();
  const usageF = ui.repUsage || 'all';
  const voicingF = ui.repVoicing || 'all';
  const accompF = ui.repAccomp || 'all';
  const sortMode = ui.repSort || 'default';

  const usageCounts = {};
  REPERTOIRE_USAGE_FILTERS.forEach(uf => {
    usageCounts[uf.id] = allItems.filter(it => matchRepertoireUsageFilter(it, uf.id)).length;
  });

  const compCounts = new Map();
  allItems.forEach(it => {
    const c = String(it.composer || '').trim();
    if (c) compCounts.set(c, (compCounts.get(c) || 0) + 1);
  });
  const topComposers = [...compCounts.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], 'ja'))
    .slice(0, 10);

  const allSuites = getAllRepertoireSuiteNames(allItems);
  const topSuites = allSuites.slice(0, 12);

  const advChips = [];
  if (voicingF !== 'all') {
    const vl = REPERTOIRE_VOICING_FILTERS.find(x => x.id === voicingF)?.label || voicingF;
    advChips.push(vl);
  }
  if (accompF !== 'all') {
    const al = REPERTOIRE_ACCOMP_FILTERS.find(x => x.id === accompF)?.label || accompF;
    advChips.push(al);
  }
  if (ui.repSuite) advChips.push(`組曲:${ui.repSuite}`);
  if (ui.repComposer) advChips.push(`作曲:${ui.repComposer}`);
  if (ui.repOnlySheet) advChips.push('楽譜あり');
  if (ui.repOnlyPracticeAudio) advChips.push('音取りあり');
  if (ui.repOnlyRefAudio) advChips.push('参考音源あり');
  const advCount = advChips.length;
  const isDrawerOpen = Boolean(ui.repFilterDrawerOpen);

  return `
    <div class="space-y-3 animate-fade">
      <!-- ヘッダー ＆ 検索・フィルター統合カード -->
      <section class="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5 shadow-sm">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-extrabold text-slate-900">🗄️ 楽曲データベース</h2>
            <span class="text-xs font-bold text-slate-500">全${allItems.length}曲</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-jump-tab="songs"
              class="jump-tab-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              🎼 練習中の曲
            </button>
            <button type="button" id="rep-export-csv-btn"
              class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              📤 CSV
            </button>
            ${canEditRep ? `
              <button type="button" id="rep-import-btn"
                class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
                📥 取込
              </button>
              <button type="button" id="rep-add-btn"
                class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                ＋ 登録
              </button>
            ` : ''}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-[1fr_190px_auto] gap-2">
          <div class="relative">
            <input id="rep-search-in" type="text" value="${esc(ui.repQuery || '')}"
              placeholder="🔍 曲名・組曲名・作曲者・実績・備考で検索..."
              class="w-full min-h-[44px] pl-3.5 pr-12 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <button type="button" id="rep-clear-q" aria-label="検索をクリア"
              class="${ui.repQuery ? '' : 'hidden '}absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-700 text-sm font-bold flex items-center justify-center">×</button>
          </div>
          <div class="flex items-center gap-1.5 md:contents">
            <select id="rep-sort-sel" class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-700">
              <option value="default" ${sortMode === 'default' ? 'selected' : ''}>登録順</option>
              <option value="suite" ${sortMode === 'suite' ? 'selected' : ''}>組曲順</option>
              <option value="title" ${sortMode === 'title' ? 'selected' : ''}>曲名順</option>
              <option value="composer" ${sortMode === 'composer' ? 'selected' : ''}>作曲者順</option>
              <option value="dur_asc" ${sortMode === 'dur_asc' ? 'selected' : ''}>短い順</option>
              <option value="dur_desc" ${sortMode === 'dur_desc' ? 'selected' : ''}>長い順</option>
            </select>
            <button type="button" id="rep-toggle-adv-drawer" aria-expanded="${isDrawerOpen ? 'true' : 'false'}"
              class="px-3 py-2 rounded-xl border text-[11px] font-extrabold shrink-0 transition ${advCount > 0 ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : (isDrawerOpen ? 'bg-slate-800 text-white border-slate-800' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200')}">
              絞り込み${advCount > 0 ? ` (${advCount})` : ''} ${isDrawerOpen ? '▲' : '▼'}
            </button>
          </div>
        </div>

        <!-- 用途フィルター（横スクロール・単一トーン） -->
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          ${REPERTOIRE_USAGE_FILTERS.map(uf => {
            const cnt = usageCounts[uf.id] || 0;
            const active = usageF === uf.id;
            return `
              <button type="button" data-rep-usage="${uf.id}"
                class="rep-usage-btn shrink-0 min-h-[40px] px-3 py-2 rounded-full text-[11px] font-extrabold border transition ${active ? 'bg-navy-900 text-white border-navy-900' : `bg-white hover:bg-slate-50 text-slate-600 border-slate-200 ${cnt === 0 ? 'opacity-50' : ''}`}">
                ${esc(uf.label)} (${cnt})
              </button>
            `;
          }).join('')}
        </div>

        ${(!isDrawerOpen && advCount > 0) ? `
          <div class="flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
            <div class="flex items-center gap-1 flex-wrap text-[10px] font-extrabold text-indigo-900">
              <span>適用中:</span>
              ${advChips.map(c => `<span class="px-2 py-0.5 rounded-full bg-white border border-indigo-200">${esc(c)}</span>`).join('')}
            </div>
            <button type="button" class="rep-clear-adv-filters-btn text-[10px] font-extrabold text-rose-600 hover:underline shrink-0">解除</button>
          </div>
        ` : ''}

        <!-- 詳細条件ドロワー -->
        <div id="rep-adv-filter-drawer" class="${isDrawerOpen ? 'pt-2.5 border-t border-slate-100 space-y-2.5' : 'hidden'}">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1 flex-wrap">
              <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">編成:</span>
              ${REPERTOIRE_VOICING_FILTERS.map(vf => `
                <button type="button" data-rep-voicing="${esc(vf.id)}"
                  class="rep-voicing-btn min-h-[40px] px-3 py-2 rounded-xl text-[11px] font-extrabold transition ${voicingF === vf.id ? 'bg-navy-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}">
                  ${esc(vf.label)}
                </button>
              `).join('')}
              <span class="text-slate-300 px-0.5">|</span>
              <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">伴奏:</span>
              ${REPERTOIRE_ACCOMP_FILTERS.map(af => `
                <button type="button" data-rep-accomp="${esc(af.id)}"
                  class="rep-accomp-btn min-h-[40px] px-3 py-2 rounded-xl text-[11px] font-extrabold transition ${accompF === af.id ? 'bg-navy-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}">
                  ${esc(af.label)}
                </button>
              `).join('')}
            </div>

            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" id="rep-tog-sheet"
                class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${ui.repOnlySheet ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-200'}">
                📁 楽譜あり
              </button>
              <button type="button" id="rep-tog-prac"
                class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${ui.repOnlyPracticeAudio ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-200'}">
                🎧 音取りあり
              </button>
              <button type="button" id="rep-tog-ref"
                class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${ui.repOnlyRefAudio ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-200'}">
                ▶️ 参考音源あり
              </button>
              ${advCount > 0 ? `<button type="button" class="rep-clear-adv-filters-btn px-2 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">リセット</button>` : ''}
            </div>
          </div>

          ${allSuites.length ? `
            <div id="rep-top-suites" class="space-y-1.5 pt-2 border-t border-slate-100">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-[10px] font-bold text-slate-500 shrink-0">📚 組曲：</span>
                <select id="rep-suite-sel" aria-label="組曲で絞り込み"
                  class="w-full sm:w-auto min-w-0 max-w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-violet-50/50 border border-violet-200 text-xs font-extrabold text-violet-900">
                  <option value="">すべての組曲（${allSuites.length}件）</option>
                  ${allSuites.map(st => `<option value="${esc(st.name)}" ${ui.repSuite === st.name ? 'selected' : ''}>${esc(st.name)}（${st.count}曲）</option>`).join('')}
                </select>
              </div>
              <div class="flex items-center gap-1 flex-wrap">
                ${topSuites.map(st => {
                  const active = ui.repSuite === st.name;
                  return `
                    <button type="button" data-rep-suite="${esc(st.name)}"
                      class="rep-suite-chip min-h-[40px] px-3 py-2 rounded-lg text-[11px] font-extrabold border transition ${active ? 'bg-violet-600 text-white border-violet-600' : 'bg-violet-50/50 hover:bg-violet-100 text-violet-900 border-violet-200'}">
                      ${esc(st.name)} (${st.count})
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${topComposers.length ? `
            <div id="rep-top-composers" class="flex items-center gap-1 flex-wrap pt-2 border-t border-slate-100">
              <span class="text-[10px] font-bold text-slate-500">作曲者：</span>
              ${topComposers.map(([comp, cnt]) => {
                const active = ui.repComposer === comp;
                return `
                  <button type="button" data-rep-comp="${esc(comp)}"
                    class="rep-comp-chip min-h-[40px] px-3 py-2 rounded-lg text-[11px] font-extrabold border transition ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'}">
                    ${esc(comp)} (${cnt})
                  </button>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>
      </section>

      <!-- 検索結果一覧 -->
      <div id="rep-results-wrap" class="space-y-2.5">
        ${renderRepertoireResultsSectionHTML()}
      </div>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 5. 顧問専用モーダル：楽曲登録・編集／削除 ＆ CSV・スプレッドシート一括取込
// ----------------------------------------------------------------------------

function openRepertoireFormModal(existingItem) {
  const canEditRep = typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor();
  if (!canEditRep) {
    showToast('楽曲データベースの追加・編集は顧問・ボイストレーナー・伴奏者のみ可能です', 'warn');
    return;
  }
  const isEdit = Boolean(existingItem);
  const folderInitVal = existingItem
    ? (existingItem.folderUrl || (existingItem.sheetStatus === 'available' ? 'あり' : (existingItem.sheetStatus === 'none' ? 'なし' : '')))
    : '';
  let extraRefs = Array.isArray(existingItem?.extraReferences)
    ? existingItem.extraReferences.map(r => ({ id: r.id || genId('rref'), label: String(r.label || ''), url: String(r.url || '') }))
    : [];
  const suiteSuggestions = getAllRepertoireSuiteNames(getSongDatabaseList()).map(x => x.name);

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">${isEdit ? '✏️ 書庫の楽曲情報を編集' : '🗄️ 新しい楽曲を書庫へ登録'}</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <form id="rep-modal-form" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-2">
          <div>
            <label class="block text-[10px] font-extrabold text-slate-600 mb-1">曲名 *</label>
            <input id="rf-title" type="text" required maxlength="120" value="${esc(existingItem?.title || '')}"
              placeholder="例：鴎 ／ 花と画家"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-extrabold text-slate-600 mb-1">作曲者・編曲者</label>
            <input id="rf-composer" type="text" maxlength="60" value="${esc(existingItem?.composer || '')}"
              placeholder="例：信長貴富 / 木下牧子"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2 p-2.5 rounded-2xl bg-violet-50/40 border border-violet-200/80">
          <div>
            <label class="block text-[10px] font-extrabold text-violet-950 mb-1">📚 組曲・曲集名（任意）</label>
            <input id="rf-suite-name" type="text" list="rf-suite-datalist" maxlength="100" value="${esc(existingItem?.suiteName || '')}"
              placeholder="例：そのあと ／ たましいのスケジュール"
              class="w-full px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-bold">
            <datalist id="rf-suite-datalist">
              ${suiteSuggestions.map(sn => `<option value="${esc(sn)}"></option>`).join('')}
            </datalist>
          </div>
          <div>
            <label class="block text-[10px] font-extrabold text-violet-950 mb-1">曲順（任意）</label>
            <input id="rf-suite-order" type="number" min="1" max="99" value="${existingItem?.suiteOrder ? esc(existingItem.suiteOrder) : ''}"
              placeholder="例：1"
              class="w-full px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-bold">
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-2">
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-1">用途・選曲区分</label>
              <input id="rf-usage" type="text" maxlength="40" value="${esc(existingItem?.usage || '')}"
                placeholder="下のボタンから選択または自由入力"
                class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-1">演奏時間（分数）</label>
              <input id="rf-duration" type="text" maxlength="16" value="${esc(existingItem?.duration || '')}"
                placeholder="例：4:20"
                class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${REPERTOIRE_USAGE_PRESETS.map(u => `
              <button type="button" data-rf-usage="${esc(u)}"
                class="rf-usage-chip min-h-[40px] px-3 py-2 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-[11px] font-extrabold text-slate-700">
                ${esc(u)}
              </button>
            `).join('')}
            <button type="button" data-rf-usage=""
              class="rf-usage-chip min-h-[40px] px-3 py-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-400">
              クリア
            </button>
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-violet-50/50 border border-violet-200 space-y-2">
          <label class="block text-[10px] font-extrabold text-violet-950">編成（例：混声 ／ 女声 ／ 男声）</label>
          <input id="rf-voicing" type="text" maxlength="40" value="${esc(existingItem?.voicing || '')}"
            placeholder="例：混声"
            class="w-full px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-bold">
          <div class="flex flex-wrap gap-1.5">
            ${REPERTOIRE_VOICING_PRESETS.map(v => `
              <button type="button" data-rf-voicing="${esc(v)}"
                class="rf-voicing-chip min-h-[40px] px-3 py-2 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-[11px] font-extrabold text-violet-900">
                ${esc(v)}
              </button>
            `).join('')}
          </div>
          <label class="block text-[10px] font-extrabold text-violet-950 pt-1">伴奏</label>
          <select id="rf-accomp" class="w-full px-3 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-bold">
            <option value="" ${!existingItem?.accompaniment ? 'selected' : ''}>未設定（編成から自動判定）</option>
            <option value="piano" ${existingItem?.accompaniment === 'piano' ? 'selected' : ''}>🎹 ピアノ伴奏あり</option>
            <option value="acapella" ${existingItem?.accompaniment === 'acapella' ? 'selected' : ''}>🎤 無伴奏</option>
          </select>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-2">
          <div>
            <label class="block text-[10px] font-extrabold text-slate-600 mb-1">📁 楽譜・音源フォルダ（Drive共有URL または「あり」「なし」）</label>
            <input id="rf-folder" type="text" value="${esc(folderInitVal)}"
              placeholder="https://drive.google.com/drive/folders/... または あり"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          </div>
          <div>
            <label class="block text-[10px] font-extrabold text-slate-600 mb-1">🎧 音取り音源</label>
            <input id="rf-prac" type="text" maxlength="30" value="${esc(existingItem?.practiceAudio || '')}"
              placeholder="例：〇 / △（一部あり）"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <div class="flex flex-wrap gap-1.5 mt-1.5">
              ${['〇', '△（一部あり）', '〇（ショート版）', ''].map(p => `
                <button type="button" data-rf-prac="${esc(p)}"
                  class="rf-prac-chip min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-[11px] font-extrabold text-slate-600">
                  ${p || 'クリア'}
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-rose-50/50 border border-rose-200 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label class="block text-[10px] font-extrabold text-rose-950">🎧 上手な参考音源（YouTube等・?t=436 の秒数付きリンクや複数演奏登録に対応）</label>
            <button type="button" id="rf-add-extra-ref" class="px-2 py-0.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 text-[10px] font-extrabold shrink-0">
              ＋ 参考音源をもう1件追加
            </button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-[170px_1fr] gap-1.5">
            <input id="rf-ref-label" type="text" maxlength="50" value="${esc(existingItem?.referenceLabel || '')}"
              placeholder="ラベル（例：全国大会名演）"
              class="w-full px-2.5 py-2 rounded-xl bg-white border border-rose-200 text-xs font-bold">
            <input id="rf-ref" type="url" value="${esc(existingItem?.referenceUrl || '')}"
              placeholder="https://youtu.be/... または https://www.youtube.com/watch?v=..."
              class="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs">
          </div>
          <div id="rf-extra-refs-wrap" class="space-y-1.5"></div>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-amber-900 mb-1">🏅 演奏実績・コンクール実績（1行1件）</label>
          <textarea id="rf-history" rows="3" placeholder="例：2025弥栄定演&#10;2026冬 浦和第一（銀）&#10;2025夏 Nコン本選 銅"
            class="w-full p-2.5 rounded-xl bg-amber-50/40 border border-amber-200 text-xs leading-relaxed">${esc(existingItem?.performanceHistory || '')}</textarea>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">📝 備考（声部数・ソロ・難所・選曲所感など）</label>
          <textarea id="rf-note" rows="3" placeholder="例：最大8声・男声ソロあり・アカペラで推進力が必要 など"
            class="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(existingItem?.note || '')}</textarea>
        </div>

        <div class="pt-1">
          <button type="submit" id="rf-save-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition">
            ${isEdit ? '✅ 変更を保存する' : '🗄️ 楽曲データベースへ登録する'}
          </button>
        </div>
        ${isEdit ? `
          <div class="pt-3 mt-2 border-t border-rose-200/80 flex justify-start">
            <button type="button" id="rf-del-btn" class="min-h-[44px] px-4 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold shrink-0">
              🗑️ この楽曲を削除
            </button>
          </div>
        ` : ''}
      </form>
    </div>
  `, root => {
    root.querySelectorAll('.rf-usage-chip').forEach(btn => btn.addEventListener('click', () => {
      const inp = root.querySelector('#rf-usage');
      if (inp) inp.value = btn.dataset.rfUsage || '';
    }));
    root.querySelectorAll('.rf-voicing-chip').forEach(btn => btn.addEventListener('click', () => {
      const inp = root.querySelector('#rf-voicing');
      if (inp) inp.value = btn.dataset.rfVoicing || '';
    }));
    root.querySelectorAll('.rf-prac-chip').forEach(btn => btn.addEventListener('click', () => {
      const inp = root.querySelector('#rf-prac');
      if (inp) inp.value = btn.dataset.rfPrac || '';
    }));

    const extraWrap = root.querySelector('#rf-extra-refs-wrap');
    const syncExtraInputs = () => {
      if (!extraWrap) return;
      extraWrap.querySelectorAll('[data-exref-idx]').forEach(row => {
        const idx = Number(row.dataset.exrefIdx);
        if (!extraRefs[idx]) return;
        extraRefs[idx].label = row.querySelector('.rf-exref-label')?.value.trim() || '';
        extraRefs[idx].url = row.querySelector('.rf-exref-url')?.value.trim() || '';
      });
    };
    const renderExtraRefs = () => {
      if (!extraWrap) return;
      if (!extraRefs.length) {
        extraWrap.innerHTML = '';
        return;
      }
      extraWrap.innerHTML = extraRefs.map((er, idx) => `
        <div data-exref-idx="${idx}" class="grid grid-cols-1 sm:grid-cols-[170px_1fr_auto] gap-1.5 items-center pt-1 border-t border-rose-200/60">
          <input type="text" maxlength="50" value="${esc(er.label)}" placeholder="ラベル（例：プロ模範演奏）"
            class="rf-exref-label w-full px-2.5 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-bold">
          <input type="url" value="${esc(er.url)}" placeholder="https://youtu.be/..."
            class="rf-exref-url w-full px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs">
          <button type="button" data-del-exref="${idx}" class="rf-del-exref px-2 py-1.5 rounded-xl bg-white hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold">削除</button>
        </div>
      `).join('');
      extraWrap.querySelectorAll('.rf-del-exref').forEach(b => b.addEventListener('click', () => {
        syncExtraInputs();
        const idx = Number(b.dataset.delExref);
        extraRefs.splice(idx, 1);
        renderExtraRefs();
      }));
    };
    renderExtraRefs();
    root.querySelector('#rf-add-extra-ref')?.addEventListener('click', () => {
      syncExtraInputs();
      extraRefs.push({ id: genId('rref'), label: '', url: '' });
      renderExtraRefs();
    });

    const delBtn = root.querySelector('#rf-del-btn');
    if (delBtn && isEdit) {
      delBtn.addEventListener('click', async () => {
        const linkedSongsCount = (db.songs || []).filter(s => {
          if (!s) return false;
          const attrs = typeof getSongAttrs === 'function' ? getSongAttrs(s.id) : {};
          return String(attrs.repertoireId || '').trim() === String(existingItem.id);
        }).length;
        const linkedCompCount = (db.competitionSongs || []).filter(cs => String(cs?.repertoire_id || '').trim() === String(existingItem.id)).length;
        const refNotes = [];
        if (linkedSongsCount > 0) refNotes.push(`練習曲 ${linkedSongsCount}件`);
        if (linkedCompCount > 0) refNotes.push(`大会記録 ${linkedCompCount}件`);
        const refWarn = refNotes.length
          ? `\n\n※現在 ${refNotes.join('・')} と紐づいています。削除しても練習曲・大会記録自体は残りますが書庫リンクが外れます。`
          : '';
        const ok = await openConfirmDialog({
          title: '書庫の楽曲を削除',
          message: `『${existingItem.title || '（無題）'}』を書庫から削除しますか？${refWarn}`,
          confirmLabel: '削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger'
        });
        if (!ok) return;
        return withButtonLock(delBtn, async () => {
          try {
            if (typeof deleteSingleRepertoireItemInSupabase === 'function') {
              await deleteSingleRepertoireItemInSupabase(existingItem.id);
            } else {
              await mutateSongDatabaseInSupabase(list => list.filter(x => x.id !== existingItem.id));
            }
            if (ui.playingRepId === existingItem.id || String(ui.playingRepId || '').startsWith(`${existingItem.id}__`)) ui.playingRepId = '';
            closeModal(true);
            renderView();
            showToast(`🗑️『${existingItem.title}』を書庫から削除しました`, 'info');
          } catch (err) {
            showToast(`削除エラー：${err?.message || err}`, 'error');
          }
        });
      });
    }

    root.querySelector('#rep-modal-form').addEventListener('submit', async e => {
      e.preventDefault();
      const title = root.querySelector('#rf-title')?.value.trim() || '';
      if (!title) {
        showToast('曲名を入力してください', 'warn');
        return;
      }
      const folderRaw = root.querySelector('#rf-folder')?.value.trim() || '';
      const isFolderUrl = /^https?:\/\//i.test(folderRaw);
      const refRaw = root.querySelector('#rf-ref')?.value.trim() || '';
      const refLabelRaw = root.querySelector('#rf-ref-label')?.value.trim() || '';
      if (refRaw && !/^https?:\/\//i.test(refRaw)) {
        showToast('参考音源URLは https:// から始まるリンクを入力してください', 'warn');
        return;
      }
      syncExtraInputs();
      const validExtraRefs = [];
      for (const er of extraRefs) {
        if (!er.url) continue;
        if (!/^https?:\/\//i.test(er.url)) {
          showToast('追加の参考音源URLも https:// から始まるリンクを入力してください', 'warn');
          return;
        }
        validExtraRefs.push({ id: er.id || genId('rref'), label: er.label, url: er.url });
      }

      const suiteName = root.querySelector('#rf-suite-name')?.value.trim() || '';
      const ordRaw = Number(root.querySelector('#rf-suite-order')?.value);
      const suiteOrder = (suiteName && Number.isFinite(ordRaw) && ordRaw > 0) ? Math.trunc(ordRaw) : null;
      const sp = splitRepVoicingAccomp(root.querySelector('#rf-voicing')?.value, root.querySelector('#rf-accomp')?.value || '');
      const nextEntry = {
        id: isEdit ? existingItem.id : genId('rep'),
        usage: root.querySelector('#rf-usage')?.value.trim() || '',
        voicing: sp.voicing,
        accompaniment: sp.accompaniment,
        suiteName,
        suiteOrder,
        title,
        composer: root.querySelector('#rf-composer')?.value.trim() || '',
        duration: root.querySelector('#rf-duration')?.value.trim() || '',
        performanceHistory: root.querySelector('#rf-history')?.value.trim() || '',
        note: root.querySelector('#rf-note')?.value.trim() || '',
        folderUrl: isFolderUrl ? folderRaw : '',
        sheetStatus: isFolderUrl
          ? 'drive'
          : (folderRaw === 'あり' ? 'available' : (folderRaw === 'なし' ? 'none' : (folderRaw ? 'available' : ''))),
        practiceAudio: root.querySelector('#rf-prac')?.value.trim() || '',
        referenceUrl: refRaw,
        referenceLabel: refRaw ? refLabelRaw : '',
        extraReferences: validExtraRefs
      };

      const saveBtn = root.querySelector('#rf-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }

      try {
        if (typeof upsertSingleRepertoireItemInSupabase === 'function') {
          await upsertSingleRepertoireItemInSupabase(nextEntry, { prepend: !isEdit });
        } else {
          await mutateSongDatabaseInSupabase(cur => {
            if (isEdit && cur.some(x => x.id === nextEntry.id)) {
              return cur.map(x => x.id === nextEntry.id ? nextEntry : x);
            }
            return [nextEntry, ...cur];
          });
        }
        closeModal(true);
        renderView();
        showToast(isEdit ? `✅『${title}』を更新しました` : `🗄️『${title}』を書庫へ登録しました！`, 'success');
      } catch (err) {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = isEdit ? '✅ 変更を保存する' : '🗄️ 楽曲データベースへ登録する';
        }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });
  });
}

/**
 * セル内改行・ダブルクォートを含む CSV または TSV（スプレッドシートからのコピペ）を2次元配列にパースする
 */
function parseDelimitedSheetText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!text.trim()) return [];

  // クォート外のタブ数とカンマ数を比較して区切り文字を自動判定
  let tabCount = 0;
  let commaCount = 0;
  let inQ = false;
  for (let i = 0; i < Math.min(text.length, 4000); i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch === '\t') tabCount++;
    else if (!inQ && ch === ',') commaCount++;
  }
  const delim = tabCount >= commaCount && tabCount > 0 ? '\t' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some(c => String(c || '').trim())) rows.push(row);
  return rows;
}

function convertSheetRowsToRepertoireItems(rows) {
  const result = [];
  let formatMode = 'auto';
  rows.forEach(r => {
    if (!Array.isArray(r)) return;
    const cols = r.map(c => String(c || '').trim());
    if (!cols.some(Boolean)) return;
    // 見出し行・タイトル行はスキップ＆12列/旧9列フォーマット自動判別
    if (cols[0] === '合唱部デジタル書庫') return;
    if (cols[0] === '用途' && (cols[2] === '組曲名' || cols[4] === '曲名')) {
      formatMode = '12col';
      return;
    }
    if (cols[0] === '用途' && (cols[2] === '曲名' || cols[1] === '編成')) {
      formatMode = '9col';
      return;
    }

    const use12Col = formatMode === '12col' || (formatMode === 'auto' && cols.length >= 12);
    if (use12Col) {
      const title = cols[4] || '';
      if (!title && !cols[5] && !cols[9] && !cols[11]) return;
      const folderRaw = cols[9] || '';
      const isUrl = /^https?:\/\//i.test(folderRaw);
      const ordNum = Number(cols[3]);
      result.push({
        id: genId('rep'),
        usage: cols[0] || '',
        voicing: splitRepVoicingAccomp(cols[1], '').voicing,
        accompaniment: splitRepVoicingAccomp(cols[1], '').accompaniment,
        suiteName: cols[2] || '',
        suiteOrder: Number.isFinite(ordNum) && ordNum > 0 ? Math.trunc(ordNum) : null,
        title: title || '（無題）',
        composer: cols[5] || '',
        duration: cols[6] || '',
        performanceHistory: cols[7] || '',
        note: cols[8] || '',
        folderUrl: isUrl ? folderRaw : '',
        sheetStatus: isUrl
          ? 'drive'
          : (folderRaw === 'あり' ? 'available' : (folderRaw === 'なし' ? 'none' : '')),
        practiceAudio: cols[10] || '',
        referenceUrl: /^https?:\/\//i.test(cols[11] || '') ? cols[11] : ''
      });
      return;
    }

    const rawTitle = cols[2] || '';
    if (!rawTitle && !cols[3] && !cols[6] && !cols[8]) return;

    const extracted = extractRepertoireSuiteFromTitle(rawTitle);
    const splitNote = splitRepertoireNoteAndHistory(cols[5] || '');
    const folderRaw = cols[6] || '';
    const isUrl = /^https?:\/\//i.test(folderRaw);
    result.push({
      id: genId('rep'),
      usage: cols[0] || '',
      voicing: splitRepVoicingAccomp(cols[1], '').voicing,
      accompaniment: splitRepVoicingAccomp(cols[1], '').accompaniment,
      suiteName: extracted.suiteName || '',
      suiteOrder: extracted.suiteOrder || null,
      title: extracted.title || rawTitle || '（無題）',
      composer: cols[3] || '',
      duration: cols[4] || '',
      performanceHistory: splitNote.performanceHistory || '',
      note: splitNote.note || '',
      folderUrl: isUrl ? folderRaw : '',
      sheetStatus: isUrl
        ? 'drive'
        : (folderRaw === 'あり' ? 'available' : (folderRaw === 'なし' ? 'none' : '')),
      practiceAudio: cols[7] || '',
      referenceUrl: /^https?:\/\//i.test(cols[8] || '') ? cols[8] : ''
    });
  });
  return result;
}

function normalizeRepVoicingAccomp(item) {
  const vRaw = item?.voicing;
  const aRaw = item?.accompaniment;
  if (typeof splitRepVoicingAccomp === 'function') {
    const sp = splitRepVoicingAccomp(vRaw, aRaw);
    return { voicing: sp.voicing, accompaniment: sp.accompaniment };
  }
  const v = String(vRaw || '').trim();
  let acc = String(aRaw || '').trim();
  const hasPiano = /ピアノ|piano/i.test(v);
  const voicing = v.replace(/[、,\s]*(ピアノ伴奏|ピアノ|piano)/ig, '').replace(/^[、,\s]+|[、,\s]+$/g, '');
  if (acc !== 'piano' && acc !== 'acapella') acc = hasPiano ? 'piano' : (v ? 'acapella' : '');
  return { voicing, accompaniment: acc };
}

function mergeRepertoireLists(baseList, incomingList) {
  const merged = baseList.map(x => {
    const sp = normalizeRepVoicingAccomp(x);
    return { ...x, voicing: sp.voicing, accompaniment: sp.accompaniment };
  });
  const makeKey = item => `${normalizeTitleKey(item.title)}__${String(item.voicing || '').trim()}`;
  const makeStrictKey = item => `${normalizeTitleKey(item.suiteName || '')}__${normalizeTitleKey(item.title)}__${String(item.voicing || '').trim()}`;
  const idToIdx = new Map();
  const strictToIdxs = new Map();
  const keyToIdxs = new Map();
  const pushIdx = (mp, key, idx) => {
    if (!mp.has(key)) mp.set(key, []);
    mp.get(key).push(idx);
  };
  merged.forEach((it, idx) => {
    if (it && it.id && !idToIdx.has(String(it.id))) {
      idToIdx.set(String(it.id), idx);
    }
    pushIdx(strictToIdxs, makeStrictKey(it), idx);
    pushIdx(keyToIdxs, makeKey(it), idx);
  });

  const pickBestMatchIdx = (idxs, inc, checkSuite) => {
    if (!Array.isArray(idxs) || !idxs.length) return undefined;
    const incCompKey = normalizeComposerCompareKey(inc.composer);
    const incSuiteKey = normalizeTitleKey(inc.suiteName || '');
    const eligible = idxs.filter(idx => {
      const prev = merged[idx];
      if (!prev) return false;
      if (!areComposersCompatible(prev.composer, inc.composer)) return false;
      if (checkSuite && incSuiteKey && prev.suiteName && normalizeTitleKey(prev.suiteName) !== incSuiteKey) return false;
      return true;
    });
    if (!eligible.length) return undefined;
    if (incCompKey) {
      const exactComp = eligible.find(idx => normalizeComposerCompareKey(merged[idx].composer) === incCompKey);
      if (exactComp !== undefined) return exactComp;
    }
    return eligible[0];
  };

  let added = 0;
  let updated = 0;
  incomingList.forEach(rawInc => {
    const sp = normalizeRepVoicingAccomp(rawInc);
    const inc = { ...rawInc, voicing: sp.voicing, accompaniment: sp.accompaniment };
    const sk = makeStrictKey(inc);
    const k = makeKey(inc);
    let hitIdx;
    if (inc.id && idToIdx.has(String(inc.id))) {
      const byIdIdx = idToIdx.get(String(inc.id));
      const prevById = merged[byIdIdx];
      const prevTk = normalizeTitleKey(prevById?.title);
      const incTk = normalizeTitleKey(inc.title);
      const titleOk = !prevTk || !incTk || prevTk === incTk;
      if (prevById && titleOk && areComposersCompatible(prevById.composer, inc.composer)) {
        hitIdx = byIdIdx;
      }
    }
    if (hitIdx === undefined) {
      hitIdx = pickBestMatchIdx(strictToIdxs.get(sk), inc, false);
    }
    if (hitIdx === undefined) {
      hitIdx = pickBestMatchIdx(keyToIdxs.get(k), inc, true);
    }
    if (hitIdx !== undefined) {
      const prev = merged[hitIdx];
      merged[hitIdx] = {
        ...prev,
        usage: inc.usage || prev.usage,
        voicing: inc.voicing || prev.voicing,
        accompaniment: inc.accompaniment || prev.accompaniment,
        suiteName: inc.suiteName || prev.suiteName || '',
        suiteOrder: inc.suiteOrder || prev.suiteOrder || null,
        title: inc.title || prev.title,
        composer: inc.composer || prev.composer,
        duration: inc.duration || prev.duration,
        performanceHistory: inc.performanceHistory || prev.performanceHistory || '',
        note: inc.note || prev.note,
        folderUrl: inc.folderUrl || prev.folderUrl,
        sheetStatus: inc.sheetStatus || prev.sheetStatus,
        practiceAudio: inc.practiceAudio || prev.practiceAudio,
        referenceUrl: inc.referenceUrl || prev.referenceUrl,
        referenceLabel: inc.referenceLabel || prev.referenceLabel || '',
        extraReferences: Array.isArray(inc.extraReferences) && inc.extraReferences.length
          ? inc.extraReferences
          : (Array.isArray(prev.extraReferences) ? prev.extraReferences : [])
      };
      updated++;
    } else {
      const nextId = (!inc.id || idToIdx.has(String(inc.id))) ? genId('rep') : inc.id;
      const toPush = nextId === inc.id ? inc : { ...inc, id: nextId };
      const newIdx = merged.length;
      if (toPush.id) idToIdx.set(String(toPush.id), newIdx);
      pushIdx(strictToIdxs, sk, newIdx);
      pushIdx(keyToIdxs, k, newIdx);
      merged.push(toPush);
      added++;
    }
  });
  return { merged, added, updated };
}

function matchRepertoireItemsForReplace(currentItems, incomingItems) {
  const cur = Array.isArray(currentItems) ? currentItems.filter(Boolean) : [];
  const inc = Array.isArray(incomingItems) ? incomingItems.filter(Boolean) : [];
  const fullPool = new Map();
  const strictPool = new Map();
  const loosePool = new Map();
  const pushPool = (mp, key, item) => {
    if (!mp.has(key)) mp.set(key, []);
    mp.get(key).push(item);
  };
  cur.forEach(oldIt => {
    if (!oldIt || !oldIt.id) return;
    const oldV = normalizeRepVoicingAccomp(oldIt).voicing;
    const fk = `${normalizeTitleKey(oldIt.suiteName || '')}__${normalizeTitleKey(oldIt.title)}__${oldV}__${normalizeComposerCompareKey(oldIt.composer)}`;
    const sk = `${normalizeTitleKey(oldIt.title)}__${oldV}__${normalizeComposerCompareKey(oldIt.composer)}`;
    const lk = `${normalizeTitleKey(oldIt.title)}__${oldV}`;
    pushPool(fullPool, fk, oldIt);
    pushPool(strictPool, sk, oldIt);
    pushPool(loosePool, lk, oldIt);
  });
  const usedIds = new Set();
  const matches = inc.map(item => {
    const incV = normalizeRepVoicingAccomp(item).voicing;
    const fk = `${normalizeTitleKey(item.suiteName || '')}__${normalizeTitleKey(item.title)}__${incV}__${normalizeComposerCompareKey(item.composer)}`;
    const sk = `${normalizeTitleKey(item.title)}__${incV}__${normalizeComposerCompareKey(item.composer)}`;
    const lk = `${normalizeTitleKey(item.title)}__${incV}`;
    const incSuiteKey = normalizeTitleKey(item.suiteName || '');
    const pick = (arr, checkSuite) => (arr || []).find(o => {
      if (usedIds.has(o.id)) return false;
      if (!areComposersCompatible(o.composer, item.composer)) return false;
      if (checkSuite && incSuiteKey && o.suiteName && normalizeTitleKey(o.suiteName) !== incSuiteKey) return false;
      return true;
    });
    const match = pick(fullPool.get(fk), false)
      || pick(strictPool.get(sk), true)
      || pick(loosePool.get(lk), true)
      || null;
    if (match) usedIds.add(match.id);
    return match;
  });
  return { matches, updatedCount: usedIds.size };
}

function decodeCsvArrayBufferAuto(buffer) {
  if (!buffer) return '';
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (!bytes.length) return '';
  // UTF-8 BOM (EF BB BF)
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (_) {
    try {
      return new TextDecoder('shift-jis').decode(bytes);
    } catch (_e2) {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function computeRepertoireImportPreview(currentItems, incomingItems, mode = 'merge') {
  const cur = Array.isArray(currentItems) ? currentItems.filter(Boolean) : [];
  const inc = Array.isArray(incomingItems) ? incomingItems.filter(Boolean) : [];
  if (mode === 'replace') {
    const { updatedCount } = matchRepertoireItemsForReplace(cur, inc);
    const added = Math.max(0, inc.length - updatedCount);
    const deleted = Math.max(0, cur.length - updatedCount);
    return { added, updated: updatedCount, deleted, totalAfter: inc.length };
  }
  const res = mergeRepertoireLists(cur, inc);
  return { added: res.added, updated: res.updated, deleted: 0, totalAfter: res.merged.length };
}

function openRepertoireImportModal() {
  const canEditRep = typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor();
  if (!canEditRep) {
    showToast('一括取込は顧問・ボイストレーナー・伴奏者のみ可能です', 'warn');
    return;
  }

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">📥 CSV ／ スプレッドシート一括取込</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <p class="text-[11px] text-slate-600 leading-relaxed">
        新12列形式（<code>用途 / 編成 / 組曲名 / 曲順 / 曲名 / 作曲者 / 分数 / 実績 / 備考 / 楽譜・音源フォルダ / 音取り音源 / 参考音源</code>）および旧9列形式のCSV（UTF-8 / Shift_JIS自動判別）に対応しています。旧9列形式の取込時は組曲と実績を自動で振り分けます。
      </p>

      <div class="space-y-2.5">
        <label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold cursor-pointer">
          📂 CSV / TSVファイルを選択して読み込む
          <input id="rep-csv-file" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain" class="hidden">
        </label>

        <textarea id="rep-import-text" rows="6"
          placeholder="ここにスプレッドシートのセル範囲をコピー＆ペースト（Ctrl+V）、または上からCSVファイルを選択してください"
          class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-mono leading-relaxed"></textarea>

        <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
          <p class="text-[10px] font-extrabold text-slate-600">取込方法</p>
          <label class="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
            <input type="radio" name="rep-imp-mode" value="merge" checked>
            <span>マージ取込（おすすめ：既存の「曲名＋編成」を更新し、新しい曲を追加）</span>
          </label>
          <label class="flex items-center gap-2 font-bold text-rose-800 cursor-pointer">
            <input type="radio" name="rep-imp-mode" value="replace">
            <span>全件入れ替え（現在の書庫リストを取込データのみで置き換え）</span>
          </label>
        </div>

        <div id="rep-import-preview-box" class="hidden p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-1 text-xs"></div>

        <button type="button" id="rep-exec-import-btn"
          class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition">
          🔍 取込内容の差分をプレビュー確認する
        </button>

        <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
          <span class="text-[10px] text-slate-500">初期収録のデジタル書庫（147曲）を補完したい場合：</span>
          <button type="button" id="rep-restore-seed-btn"
            class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold shrink-0">
            🔄 初期147曲をマージ復元
          </button>
        </div>
      </div>
    </div>
  `, root => {
    const fileIn = root.querySelector('#rep-csv-file');
    const textIn = root.querySelector('#rep-import-text');
    const previewBox = root.querySelector('#rep-import-preview-box');
    const execBtn = root.querySelector('#rep-exec-import-btn');
    let previewConfirmed = false;

    const resetPreviewConfirmation = () => {
      previewConfirmed = false;
      if (previewBox) {
        previewBox.classList.add('hidden');
        previewBox.innerHTML = '';
      }
      if (execBtn && !execBtn.disabled) {
        execBtn.textContent = '🔍 取込内容の差分をプレビュー確認する';
      }
    };

    textIn?.addEventListener('input', resetPreviewConfirmation);
    root.querySelectorAll('input[name="rep-imp-mode"]').forEach(r => r.addEventListener('change', resetPreviewConfirmation));

    fileIn?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const decoded = decodeCsvArrayBufferAuto(reader.result);
        if (textIn) textIn.value = decoded;
        fileIn.value = '';
        resetPreviewConfirmation();
        showToast(`📂 ${file.name} を読み込みました（差分プレビューを確認して確定してください）`, 'info');
      };
      reader.onerror = () => {
        fileIn.value = '';
        showToast('ファイルの読み込みに失敗しました', 'error');
      };
      reader.readAsArrayBuffer(file);
    });

    execBtn?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const raw = textIn?.value || '';
      const parsedRows = parseDelimitedSheetText(raw);
      const incoming = convertSheetRowsToRepertoireItems(parsedRows);
      if (!incoming.length) {
        showToast('有効な楽曲データが見つかりませんでした（12列または旧9列のCSV／シート貼り付けを確認してください）', 'warn');
        return;
      }
      const mode = root.querySelector('input[name="rep-imp-mode"]:checked')?.value || 'merge';
      if (!previewConfirmed) {
        const preview = computeRepertoireImportPreview(getSongDatabaseList(), incoming, mode);
        previewConfirmed = true;
        if (previewBox) {
          previewBox.innerHTML = `
            <p class="font-extrabold text-amber-950">📋 取込プレビュー（まだ反映されていません）</p>
            <p class="font-bold text-slate-800">新規追加: <span class="text-indigo-700">${preview.added}曲</span> ／ 既存更新: <span class="text-emerald-700">${preview.updated}曲</span> ／ 削除: <span class="${preview.deleted > 0 ? 'text-rose-700 font-extrabold' : 'text-slate-600'}">${preview.deleted}曲</span>（反映後 計 ${preview.totalAfter}曲）</p>
            ${preview.deleted > 0 ? '<p class="text-[11px] font-bold text-rose-700">⚠️ 全件入れ替えのため、今回のデータに含まれない既存曲が削除されます。</p>' : ''}
          `;
          previewBox.classList.remove('hidden');
        }
        btn.textContent = mode === 'replace'
          ? `⚠️ 上記差分（削除 ${preview.deleted}曲）を確認して全件入れ替えを実行`
          : `✅ 上記差分を確認して取り込みを実行する`;
        return;
      }

      btn.disabled = true;
      btn.textContent = '取込中...';
      try {
        let stats = { added: incoming.length, updated: 0 };
        await mutateSongDatabaseInSupabase(cur => {
          if (mode === 'replace') {
            // 全件入れ替え時も既存曲の ID（repertoireId 参照先）と extraReferences を可能な限り引き継いで孤児化を防止
            const { matches } = matchRepertoireItemsForReplace(cur, incoming);
            return incoming.map((inc, idx) => {
              const match = matches[idx];
              if (!match) return inc;
              return {
                ...inc,
                id: match.id,
                extraReferences: (Array.isArray(inc.extraReferences) && inc.extraReferences.length)
                  ? inc.extraReferences
                  : (Array.isArray(match.extraReferences) ? match.extraReferences : [])
              };
            });
          }
          const res = mergeRepertoireLists(cur, incoming);
          stats = { added: res.added, updated: res.updated };
          return res.merged;
        });
        closeModal(true);
        renderView();
        showToast(
          mode === 'replace'
            ? `✅ 書庫データを全${incoming.length}曲に入れ替えました`
            : `✅ 取込完了！（新規追加 ${stats.added}曲 ／ 既存更新 ${stats.updated}曲）`,
          'success'
        );
      } catch (err) {
        btn.disabled = false;
        previewConfirmed = false;
        btn.textContent = '🔍 取込内容の差分をプレビュー確認する';
        showToast(`取込エラー：${err?.message || err}`, 'error');
      }
    });

    root.querySelector('#rep-restore-seed-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const seeds = Array.isArray(window.DEFAULT_SONG_DATABASE) ? window.DEFAULT_SONG_DATABASE : [];
      if (!seeds.length) return;
      const ok = await openConfirmDialog({
        title: '初期147曲をマージ復元',
        message: '初期収録のデジタル書庫（147曲）を現在の書庫にマージしますか？\n※既存の曲は作曲者・編成・組曲を照合して補完されます。',
        confirmLabel: 'マージ復元する',
        cancelLabel: 'キャンセル'
      });
      if (!ok) return;
      return withButtonLock(btn, async () => {
        try {
          let stats = { added: 0, updated: 0 };
          await mutateSongDatabaseInSupabase(cur => {
            const res = mergeRepertoireLists(cur, seeds);
            stats = { added: res.added, updated: res.updated };
            return res.merged;
          });
          closeModal(true);
          renderView();
          showToast(`🔄 初期147曲データをマージしました（追加 ${stats.added}曲 ／ 補完 ${stats.updated}曲）`, 'success');
        } catch (err) {
          showToast(`復元エラー：${err?.message || err}`, 'error');
        }
      });
    });
  });
}

function exportRepertoireToCSV(opts = {}) {
  const allItems = getSongDatabaseList();
  const filteredOnly = Boolean(opts && typeof opts === 'object' && opts.filteredOnly === true);
  const targetList = filteredOnly ? filterAndSortRepertoire(allItems) : allItems;
  if (!targetList.length) {
    showToast('出力する楽曲がありません', 'warn');
    return;
  }
  const csvEsc = typeof escapeCsvCell === 'function'
    ? escapeCsvCell
    : (v => `"${String(v ?? '').replace(/^([\s]*[=+\-@])/, "'$1").replace(/"/g, '""')}"`);
  const headers = ['用途', '編成', '組曲名', '曲順', '曲名', '作曲者', '分数', '実績', '備考', '楽譜・音源フォルダ', '音取り音源', '参考音源'];
  const lines = [
    headers.map(csvEsc).join(','),
    ...targetList.map(it => {
      const folderCell = it.folderUrl || (it.sheetStatus === 'available' ? 'あり' : (it.sheetStatus === 'none' ? 'なし' : ''));
      return [
        it.usage || '',
        [it.voicing, it.accompaniment === 'piano' ? 'ピアノ' : ''].filter(Boolean).join('、'),
        it.suiteName || '',
        it.suiteOrder || '',
        it.title || '',
        it.composer || '',
        it.duration || '',
        it.performanceHistory || '',
        it.note || '',
        folderCell,
        it.practiceAudio || '',
        it.referenceUrl || ''
      ].map(csvEsc).join(',');
    })
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `choirlog_repertoire_${getTodayISO()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
  showToast(`📤 楽曲リスト（${targetList.length}曲）をCSV出力しました`, 'success');
}

// ----------------------------------------------------------------------------
// 6. イベントバインド
// ----------------------------------------------------------------------------

function bindRepertoireResultsEvents(scopeRoot) {
  if (!scopeRoot || scopeRoot._repDelegatedBound) return;
  scopeRoot._repDelegatedBound = true;

  scopeRoot.addEventListener('click', e => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    if (target.closest('#rep-reset-filters')) {
      ui.repUsage = 'all';
      ui.repVoicing = 'all';
      ui.repAccomp = 'all';
      ui.repSuite = '';
      ui.repComposer = '';
      ui.repOnlySheet = false;
      ui.repOnlyPracticeAudio = false;
      ui.repOnlyRefAudio = false;
      ui.repQuery = '';
      ui.repVisibleLimit = 48;
      renderView();
      return;
    }

    if (target.closest('#rep-show-more-btn')) {
      ui.repVisibleLimit = (Number(ui.repVisibleLimit) || 48) + 60;
      scopeRoot.innerHTML = renderRepertoireResultsSectionHTML();
      return;
    }

    if (target.closest('#rep-show-all-btn')) {
      ui.repVisibleLimit = (Number(ui.repVisibleLimit) || 48) + 100;
      scopeRoot.innerHTML = renderRepertoireResultsSectionHTML();
      return;
    }

    const detailCard = target.closest('[data-rep-detail]');
    if (detailCard && !target.closest('a, button')) {
      openRepertoireDetailModal(detailCard.dataset.repDetail);
      return;
    }
  });
  scopeRoot.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const detailCard = e.target?.closest?.('[data-rep-detail]');
    if (detailCard && e.target === detailCard) {
      e.preventDefault();
      openRepertoireDetailModal(detailCard.dataset.repDetail);
    }
  });
}

function bindRepertoireEvents() {
  const canEditRep = () => (typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor());

  document.getElementById('rep-add-btn')?.addEventListener('click', () => {
    if (canEditRep()) openRepertoireFormModal(null);
  });

  document.getElementById('rep-import-btn')?.addEventListener('click', () => {
    if (canEditRep()) openRepertoireImportModal();
  });

  document.getElementById('rep-export-csv-btn')?.addEventListener('click', () => exportRepertoireToCSV({ filteredOnly: false }));

  const searchIn = document.getElementById('rep-search-in');
  const clearQBtn = document.getElementById('rep-clear-q');
  const resultsWrap = document.getElementById('rep-results-wrap');

  if (resultsWrap) {
    bindRepertoireResultsEvents(resultsWrap);
  }

  // 日本語IME変換中にフォーカスや変換候補が飛ばないよう検索結果コンテナのみ部分更新
  if (searchIn && resultsWrap) {
    const updateResultsOnly = nextVal => {
      if (ui.repQuery === nextVal) return;
      ui.repQuery = nextVal;
      ui.repVisibleLimit = 48;
      clearQBtn?.classList.toggle('hidden', !nextVal);
      resultsWrap.innerHTML = renderRepertoireResultsSectionHTML();
    };
    if (typeof bindImeSafeSearchInput === 'function') {
      bindImeSafeSearchInput(searchIn, { debounceMs: 120, onSearch: updateResultsOnly });
    } else {
      searchIn.addEventListener('input', e => updateResultsOnly(e.target.value));
    }
  }

  clearQBtn?.addEventListener('click', () => {
    ui.repQuery = '';
    ui.repVisibleLimit = 48;
    if (searchIn) {
      searchIn.value = '';
      searchIn.focus();
    }
    clearQBtn.classList.add('hidden');
    if (resultsWrap) {
      resultsWrap.innerHTML = renderRepertoireResultsSectionHTML();
    }
  });

  document.getElementById('rep-toggle-adv-drawer')?.addEventListener('click', () => {
    ui.repFilterDrawerOpen = !ui.repFilterDrawerOpen;
    renderView();
  });

  document.querySelectorAll('.rep-clear-adv-filters-btn').forEach(btn => btn.addEventListener('click', () => {
    ui.repVoicing = 'all';
    ui.repAccomp = 'all';
    ui.repSuite = '';
    ui.repComposer = '';
    ui.repOnlySheet = false;
    ui.repOnlyPracticeAudio = false;
    ui.repOnlyRefAudio = false;
    ui.repVisibleLimit = 48;
    renderView();
  }));

  document.getElementById('rep-sort-sel')?.addEventListener('change', e => {
    ui.repSort = e.target.value || 'default';
    ui.repVisibleLimit = 48;
    renderView();
  });

  document.querySelectorAll('.rep-usage-btn').forEach(b => b.addEventListener('click', () => {
    ui.repUsage = b.dataset.repUsage || 'all';
    ui.repVisibleLimit = 48;
    renderView();
  }));

  document.querySelectorAll('.rep-voicing-btn').forEach(b => b.addEventListener('click', () => {
    ui.repVoicing = b.dataset.repVoicing || 'all';
    ui.repVisibleLimit = 48;
    renderView();
  }));

  document.querySelectorAll('.rep-accomp-btn').forEach(b => b.addEventListener('click', () => {
    ui.repAccomp = b.dataset.repAccomp || 'all';
    ui.repVisibleLimit = 48;
    renderView();
  }));

  document.getElementById('rep-tog-sheet')?.addEventListener('click', () => {
    ui.repOnlySheet = !ui.repOnlySheet;
    ui.repVisibleLimit = 48;
    renderView();
  });

  document.getElementById('rep-tog-prac')?.addEventListener('click', () => {
    ui.repOnlyPracticeAudio = !ui.repOnlyPracticeAudio;
    ui.repVisibleLimit = 48;
    renderView();
  });

  document.getElementById('rep-tog-ref')?.addEventListener('click', () => {
    ui.repOnlyRefAudio = !ui.repOnlyRefAudio;
    ui.repVisibleLimit = 48;
    renderView();
  });

  document.getElementById('rep-suite-sel')?.addEventListener('change', e => {
    ui.repSuite = e.target.value || '';
    ui.repVisibleLimit = 48;
    renderView();
  });

  document.querySelectorAll('#rep-top-suites .rep-suite-chip').forEach(b => b.addEventListener('click', () => {
    const sn = b.dataset.repSuite || '';
    ui.repSuite = ui.repSuite === sn ? '' : sn;
    ui.repVisibleLimit = 48;
    renderView();
  }));

  document.querySelectorAll('#rep-top-composers .rep-comp-chip').forEach(b => b.addEventListener('click', () => {
    const comp = b.dataset.repComp || '';
    ui.repComposer = ui.repComposer === comp ? '' : comp;
    ui.repVisibleLimit = 48;
    renderView();
  }));
}

// ----------------------------------------------------------------------------
// 7. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.repertoire = {
  title: '🗄️ 楽曲データベース',
  render: renderRepertoireView,
  bind: bindRepertoireEvents
};

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    decodeCsvArrayBufferAuto,
    computeRepertoireImportPreview,
    parseDelimitedSheetText,
    convertSheetRowsToRepertoireItems,
    mergeRepertoireLists,
    extractRepertoireSuiteFromTitle,
    splitRepertoireNoteAndHistory,
    getAllRepertoireSuiteNames,
    inferSongPrefillFromRepertoire,
    getVoicingBadgeMeta,
    getAccompBadgeMeta,
    findSiblingVoicingRepertoireItems
  });
}
// ============================================================================
// End of js/song_database.js
