/**
 * 最新更新: the start page's log of what's new, a day at a time, newest first. Only what a visitor would notice and care
 * about (new places, new things to do, big fixes), a line each, in every language (English when one is missing).
 * Add a day at the top when a push brings something worth telling.
 */
export interface ChangeDay { date: string; items: Record<string, string[]> & { en: string[] } }

export const CHANGELOG: ChangeDay[] = [
  {
    date: '2026-12-11',
    items: {
      en: ["Burn incense at 梁杰财's memorial: an altar with his portrait.", "No more flicker: Paro Taktsang from afar, hall carpet ends.", "Phones: the start view looks out over the park, the monk always in sight.", "Incense: past three sticks at a hall, it says so at once.", "The blue ? is back over the help stands.", "Hall carpets woven with gold clouds (祥雲).", "A bigger Kalachakra, with clearer faces.", "The stupa's name steles no longer look cracked.", "Phones: fast taps no longer zoom the page.", "Sessions on the news boards open their hall’s Zoom room by themselves, 20 minutes before."],
      'zh-Hant': ["梁杰财靈堂改設供桌與遺像，可上香。", "修正閃爍：遠看虎穴寺、殿內地毯邊緣。", "手機開始畫面可俯瞰園區，僧人始終在畫面中。", "上香：同一殿已上滿三炷，立即提示。", "說明台上方的藍色「?」回來了。", "殿內地毯改織金色祥雲。", "時輪金剛像加大，面容更清晰。", "寶塔名碑不再有裂紋。", "手機快速點按不再放大頁面。", "告示板上的共修，開始前二十分鐘自動開放該殿的 Zoom 房間。"],
      'zh-Hans': ["梁杰财灵堂改设供桌与遗像，可上香。", "修正闪烁：远看虎穴寺、殿内地毯边缘。", "手机开始画面可俯瞰园区，僧人始终在画面中。", "上香：同一殿已上满三炷，立即提示。", "说明台上方的蓝色「?」回来了。", "殿内地毯改织金色祥云。", "时轮金刚像加大，面容更清晰。", "宝塔名碑不再有裂纹。", "手机快速点按不再放大页面。", "告示板上的共修，开始前二十分钟自动开放该殿的 Zoom 房间。"],
      ja: ["梁杰财の霊前に供卓と遺影、お焼香ができます。", "ちらつきを修正：遠くのタクツァン僧院、堂内の敷物の端。", "スマートフォンのスタート画面から園内を見渡せ、僧侶も常に見えます。", "お線香：一つの堂で3本を超えると、すぐにお知らせ。", "説明台の上の青い「?」が戻りました。", "堂内の敷物は金の瑞雲模様に。", "時輪金剛像が大きく、お顔もはっきりと。", "宝塔の名碑のひび割れを修正。", "スマートフォン：素早く連打してもページが拡大されません。", "お知らせ板の法会は、開始20分前に堂のZoomルームが自動で開きます。"],
      ko: ["梁杰财 영단에 제단과 영정, 분향할 수 있습니다.", "깜박임 수정: 멀리서 본 탁상 사원, 법당 카펫 끝.", "휴대폰 시작 화면에서 경내를 내려다보며, 스님이 늘 보입니다.", "향: 한 전각에 3개비를 넘기면 바로 알려 줍니다.", "안내대 위 파란 '?'가 돌아왔습니다.", "법당 카펫에 금빛 상서로운 구름 무늬.", "시륜금강상이 더 커지고 얼굴이 더 또렷해졌습니다.", "보탑 이름 비석의 금 간 자국을 고쳤습니다.", "휴대폰: 빠르게 연타해도 화면이 확대되지 않습니다.", "게시판에 올린 법회는 시작 20분 전에 그 전각의 Zoom 방이 저절로 열립니다."],
      vi: ["Linh đường 梁杰财: bàn thờ có di ảnh, có thể dâng hương.", "Hết nhấp nháy: Tu viện Taktsang nhìn từ xa, mép thảm trong điện.", "Trên điện thoại: màn hình đầu nhìn ra toàn khuôn viên, luôn thấy vị sư.", "Dâng hương: quá ba nén ở một điện, báo ngay.", "Dấu ? màu xanh đã trở lại trên các bục hướng dẫn.", "Thảm trong điện dệt mây lành màu vàng.", "Tượng Thời Luân lớn hơn, gương mặt rõ hơn.", "Bia tên bảo tháp không còn vết nứt.", "Trên điện thoại: chạm nhanh không còn phóng to trang.", "Buổi tu trên bảng tin tự mở phòng Zoom của điện 20 phút trước giờ bắt đầu."],
      th: ["อนุสรณ์ 梁杰财: โต๊ะบูชาพร้อมรูปถ่าย จุดธูปได้", "แก้การกะพริบ: วัดทักซังเมื่อมองไกล ขอบพรมในวิหาร", "บนโทรศัพท์: หน้าเริ่มมองเห็นทั่วทั้งสวน เห็นพระเสมอ", "จุดธูป: เกินสามดอกในวิหารเดียว แจ้งทันที", "เครื่องหมาย ? สีฟ้ากลับมาเหนือแท่นคำอธิบายแล้ว", "พรมในวิหารทอลายเมฆมงคลสีทอง", "พระกาลจักรองค์ใหญ่ขึ้น พระพักตร์ชัดขึ้น", "ศิลาจารึกชื่อสถูปไม่มีรอยร้าวอีกแล้ว", "บนโทรศัพท์: แตะเร็ว ๆ ไม่ทำให้หน้าจอขยายอีกต่อไป", "พิธีบนกระดานข่าวจะเปิดห้อง Zoom ของวิหารเองก่อนเริ่ม 20 นาที"],
    },
  },
  {
    date: '2026-12-10',
    items: {
      en: ["Prayer flags: one a day for each person.", "Buddha's hand (佛手): a new seed for the tree garden.", "Notices on the news boards; tap one for the full text.", "A memorial for 梁杰财 in the West Esoteric Court.", "The map zooms and pans (pinch on phones).", "News boards have a calendar: Buddhist holidays in the next 60 days.", "Four new fruit trees.", "The great prayer wheel turns smoothly.", "The deities glow brighter at night.", "Thangka titles in every language.", "A sixth server."],
      'zh-Hant': ["風馬旗改為每人每天一面。", "果園新增佛手種子。", "公告亭新增活動公告，點開可看全文。", "西密苑設梁杰财靈堂。", "地圖可放大、拖曳（手機用雙指縮放）。", "公告亭新增日曆：未來六十天的佛教節日。", "新增四種果樹。", "大轉經輪轉動更順暢。", "夜裡諸尊像更明亮。", "唐卡標題以各種語言顯示。", "新增第六個伺服器。"],
      'zh-Hans': ["风马旗改为每人每天一面。", "果园新增佛手种子。", "公告亭新增活动公告，点开可看全文。", "西密苑设梁杰财灵堂。", "地图可放大、拖动（手机用双指缩放）。", "公告亭新增日历：未来六十天的佛教节日。", "新增四种果树。", "大转经轮转动更顺畅。", "夜里诸尊像更明亮。", "唐卡标题以各种语言显示。", "新增第六个服务器。"],
      ja: ["祈りの旗は一人一日一枚に。", "果樹園に仏手柑の種。", "掲示板にお知らせ、タップで全文。", "西密苑に梁杰财の霊前。", "地図の拡大・移動（スマートフォンはピンチで）。", "掲示板にカレンダー：これから60日の仏教行事。", "新しい果樹が4種。", "大マニ車がなめらかに回ります。", "夜、尊像がより明るく。", "タンカの題名が全言語に。", "6つ目のサーバーを追加。"],
      ko: ["기도 깃발은 한 사람 하루 한 장.", "과수원에 불수감 씨앗 추가.", "게시판에 행사 공지, 누르면 전문.", "서밀원에 梁杰财 영단.", "지도 확대·이동 (휴대폰은 두 손가락으로).", "게시판에 달력: 앞으로 60일의 불교 기념일.", "새 과일나무 4종.", "큰 마니차가 부드럽게 돕니다.", "밤에 존상들이 더 밝게 빛납니다.", "탱화 제목이 모든 언어로.", "여섯 번째 서버 추가."],
      vi: ["Cờ cầu nguyện: mỗi người một lá mỗi ngày.", "Hạt giống Phật thủ mới cho vườn cây.", "Bảng tin có thông báo sự kiện; chạm để xem toàn văn.", "Linh đường cho 梁杰财 ở Tây Mật Uyển.", "Bản đồ phóng to và kéo được (chụm hai ngón trên điện thoại).", "Bảng tin có lịch: ngày lễ Phật giáo trong 60 ngày tới.", "Bốn loại cây ăn quả mới.", "Bánh xe cầu nguyện lớn quay mượt hơn.", "Ban đêm các tôn tượng sáng hơn.", "Tên tranh thangka bằng mọi ngôn ngữ.", "Thêm máy chủ thứ sáu."],
      th: ["ธงมนตร์: คนละหนึ่งผืนต่อวัน", "เมล็ดส้มมือใหม่สำหรับสวนต้นไม้", "ป้ายข่าวมีประกาศกิจกรรม แตะเพื่ออ่านทั้งหมด", "ที่ตั้งศพของ 梁杰财 ในอารามมนตรยานตะวันตก", "แผนที่ซูมและเลื่อนได้ (บนโทรศัพท์ใช้สองนิ้ว)", "ป้ายข่าวมีปฏิทิน: วันสำคัญทางพุทธศาสนาใน 60 วันข้างหน้า", "ต้นไม้ผลใหม่ 4 ชนิด", "กงล้อมนต์ใหญ่หมุนลื่นขึ้น", "พระรูปสว่างขึ้นในยามค่ำคืน", "ชื่อทังกาแสดงทุกภาษา", "เพิ่มเซิร์ฟเวอร์ที่หก"],
    },
  },
  {
    date: '2026-12-09',
    items: {
      en: ["Kūkai (Kōbō Daishi) in the Eastern Esoteric Hall.", "Marīcī now rings the great bell.", "The moon follows its real phases.", "In cultivation: a lotus seat, a star above you, any chant.", "Garden plants glow on their last day; picking one then earns merit.", "News boards no longer flicker from afar.", "A truer sun, and constellation lines in soft gold."],
      'zh-Hant': ["東密殿新供弘法大師空海像。", "摩利支天現身敲響大鐘。", "月亮隨真實月相盈虧。", "修行時：坐蓮花座，頭頂一顆明星，可選任何梵唄。", "花園植物最後一天會發光；此時摘取可得功德。", "公告亭遠看不再閃爍。", "太陽更真實，星宿連線改為柔和金光。"],
      'zh-Hans': ["东密殿新供弘法大师空海像。", "摩利支天现身敲响大钟。", "月亮随真实月相盈亏。", "修行时：坐莲花座，头顶一颗明星，可选任何梵呗。", "花园植物最后一天会发光；此时摘取可得功德。", "公告亭远看不再闪烁。", "太阳更真实，星宿连线改为柔和金光。"],
      ja: ["東密殿に弘法大師空海像。", "摩利支天が現れて大鐘を撞きます。", "月が実際の満ち欠けどおりに。", "修行中：蓮華座、頭上に明るい星、どの梵唄も選べます。", "庭の植物は最後の日に光り、そのとき摘むと功徳。", "掲示亭が遠くからちらつかなくなりました。", "よりリアルな太陽、星宿の線はやわらかな金色に。"],
      ko: ["동밀전에 홍법대사 구카이상.", "마리지천이 나타나 큰 종을 칩니다.", "달이 실제 위상대로 차고 기웁니다.", "수행 중: 연화좌, 머리 위의 밝은 별, 어떤 범패든 선택.", "정원 식물은 마지막 날 빛나며, 그때 따면 공덕.", "게시정이 멀리서 깜박이지 않습니다.", "더 실감 나는 해, 별자리 선은 부드러운 금빛."],
      vi: ["Tượng Hoằng Pháp Đại Sư Không Hải ở Điện Đông Mật.", "Ma Lợi Chi Thiên hiện ra đánh đại hồng chung.", "Mặt trăng tròn khuyết theo tuần trăng thật.", "Khi tu tập: tòa sen, một ngôi sao sáng trên đầu, chọn bất kỳ bài tụng nào.", "Cây trong vườn phát sáng vào ngày cuối; hái lúc đó được công đức.", "Bảng tin không còn nhấp nháy từ xa.", "Mặt trời chân thực hơn, đường nối chòm sao màu vàng dịu."],
      th: ["รูปคูไก (โคโบไดชิ) ในวิหารมนตรยานตะวันออก", "พระมารีจีปรากฏมาตีระฆังใหญ่", "พระจันทร์ข้างขึ้นข้างแรมตามจริง", "ขณะปฏิบัติ: นั่งบนบัลลังก์บัว มีดาวสว่างเหนือศีรษะ เลือกบทสวดใดก็ได้", "พืชในสวนเรืองแสงในวันสุดท้าย เก็บตอนนั้นได้บุญ", "ป้ายข่าวไม่กะพริบเมื่อมองจากไกล", "ดวงอาทิตย์สมจริงขึ้น เส้นกลุ่มดาวเป็นสีทองนุ่ม"],
    },
  },
  {
    date: '2026-12-08',
    items: {
      en: ["240 flowers in each hall, in 24 vases.", "A smoother Kalachakra statue.", "A sharp night sky on phones.", "No freeze when changing graphics.", "Google sign-in works on phones."],
      'zh-Hant': ["每座殿可供 240 枝花，花瓶增至 24 個。", "時輪金剛像更完整細緻。", "手機上的夜空更清晰。", "切換畫質不再卡住。", "手機可用 Google 登入。"],
      'zh-Hans': ["每座殿可供 240 枝花，花瓶增至 24 个。", "时轮金刚像更完整细致。", "手机上的夜空更清晰。", "切换画质不再卡住。", "手机可用 Google 登录。"],
      ja: ["各お堂に花240本、花瓶24個。", "時輪金剛像がより滑らかに。", "スマートフォンの夜空がくっきり。", "画質の切り替えで止まらなくなりました。", "スマートフォンで Google ログインが使えます。"],
      ko: ["법당마다 꽃 240송이, 꽃병 24개.", "시륜금강상이 더 매끄러워졌습니다.", "휴대폰의 밤하늘이 선명해졌습니다.", "그래픽을 바꿔도 멈추지 않습니다.", "휴대폰에서 Google 로그인이 됩니다."],
      vi: ["240 bông hoa mỗi điện, trong 24 bình.", "Tượng Thời Luân Kim Cang mượt hơn.", "Bầu trời đêm sắc nét trên điện thoại.", "Đổi đồ họa không còn bị đứng hình.", "Đăng nhập Google trên điện thoại đã hoạt động."],
      th: ["ดอกไม้ 240 ดอกต่อวิหาร ในแจกัน 24 ใบ", "พระรูปกาลจักรเรียบเนียนขึ้น", "ท้องฟ้ากลางคืนคมชัดบนโทรศัพท์", "เปลี่ยนกราฟิกโดยไม่ค้าง", "ลงชื่อเข้าใช้ Google บนโทรศัพท์ได้แล้ว"],
    },
  },
  {
    date: '2026-12-07',
    items: {
      en: ["The Kalachakra Hall, behind the Guanyin Hall.", "A taps-per-second gauge under the “Tap fast” button.", "Vajrapani now stands in 西密苑.", "Fruit trees bear 20 fruit; the planter earns 10 merit for each one picked.", "Fewer crashes on phones.", "iPhone sound plays even with the silent switch on."],
      'zh-Hant': ["觀音殿後方新建時輪殿。", "「快速連按」按鈕下方新增每秒次數儀表。", "西密苑改立金剛手菩薩。", "果樹結 20 顆果，每被摘一顆，種的人得 10 功德。", "手機較少當機。", "iPhone 開靜音也聽得到聲音。"],
      'zh-Hans': ["观音殿后方新建时轮殿。", "“快速连按”按钮下方新增每秒次数仪表。", "西密苑改立金刚手菩萨。", "果树结 20 颗果，每被摘一颗，种的人得 10 功德。", "手机较少崩溃。", "iPhone 开静音也听得到声音。"],
      ja: ["観音殿の後ろに時輪殿ができました。", "「連打」ボタンの下に1秒あたりの回数メーター。", "西密苑に金剛手菩薩。", "果樹の実は20個。1つ摘まれるごとに植えた人に功徳10。", "スマートフォンで落ちにくくなりました。", "iPhone で消音スイッチがオンでも音が出ます。"],
      ko: ["관음전 뒤에 시륜전이 생겼습니다.", "“빠르게 눌러” 버튼 아래에 초당 횟수 계기판.", "서밀원에 금강수보살.", "과일나무 열매 20개, 하나 따일 때마다 심은 사람에게 공덕 10.", "휴대폰에서 덜 멈춥니다.", "iPhone 무음 스위치를 켜도 소리가 납니다."],
      vi: ["Điện Thời Luân, sau Điện Quán Âm.", "Đồng hồ đếm số lần chạm mỗi giây dưới nút “Chạm nhanh”.", "Kim Cang Thủ Bồ Tát nay ở Tây Mật uyển.", "Cây ăn quả có 20 quả; mỗi quả được hái, người trồng được 10 công đức.", "Điện thoại ít bị văng hơn.", "iPhone có tiếng cả khi bật công tắc im lặng."],
      th: ["วิหารกาลจักร หลังวิหารกวนอิม", "มาตรวัดจำนวนแตะต่อวินาที ใต้ปุ่ม “แตะเร็ว ๆ”", "พระวัชรปาณีใน 西密苑", "ต้นไม้ผลมี 20 ผล ทุกผลที่ถูกเก็บ ผู้ปลูกได้บุญ 10", "โทรศัพท์ค้างน้อยลง", "iPhone มีเสียงแม้เปิดสวิตช์ปิดเสียง"],
    },
  },
  {
    date: '2026-12-06',
    items: {
      en: ["Zoom sessions fill the whole window.", "Menus fit phones held sideways.", "Two new statues: Four-Armed and Thousand-Armed Chenrezig.", "Extended orchard.", "Prayer-flag huts on the map and in Fast travel.", "Frame rate fix."],
      'zh-Hant': ["Zoom 直播佔滿整個視窗。", "手機橫放時，各選單都合於螢幕。", "新增兩尊聖像：四臂觀音與千手千眼觀世音菩薩。", "果園擴大。", "經幡小屋標在地圖上，也可快速移動前往。", "畫面更流暢。"],
      'zh-Hans': ["Zoom 直播占满整个窗口。", "手机横放时，各菜单都适合屏幕。", "新增两尊圣像：四臂观音与千手千眼观世音菩萨。", "果园扩大。", "经幡小屋标在地图上，也可快速移动前往。", "画面更流畅。"],
      ja: ["Zoom のライブが画面いっぱいに。", "スマートフォン横向きでもメニューが収まります。", "新しい尊像：四臂観音と千手千眼観世音菩薩。", "果樹園が広がりました。", "祈祷旗の小屋が地図とファストトラベルに。", "フレームレートを改善。"],
      ko: ["Zoom 라이브가 창 전체를 채웁니다.", "휴대폰을 가로로 들어도 메뉴가 화면에 맞습니다.", "새 존상: 사비관음과 천수천안관세음보살.", "과수원이 넓어졌습니다.", "기도 깃발 오두막이 지도와 빠른 이동에.", "프레임 속도 개선."],
      vi: ["Buổi Zoom chiếm trọn cửa sổ.", "Các trình đơn vừa màn hình khi cầm ngang điện thoại.", "Hai tôn tượng mới: Quán Âm Tứ Thủ và Thiên Thủ Thiên Nhãn Quán Thế Âm.", "Vườn cây ăn quả được mở rộng.", "Chòi cờ cầu nguyện có trên bản đồ và Di chuyển nhanh.", "Sửa tốc độ khung hình."],
      th: ["Zoom แสดงเต็มหน้าต่าง", "เมนูพอดีจอเมื่อถือโทรศัพท์แนวนอน", "พระรูปใหม่: พระอวโลกิเตศวรสี่กร และพันกรพันเนตร", "ขยายสวนผลไม้", "กระท่อมธงมนต์บนแผนที่และเดินทางด่วน", "แก้อัตราเฟรม"],
    },
  },
  {
    date: '2026-12-05',
    items: {
      en: ["A button at the top right takes you back to the start screen.", "The cliff temple grows: red roofs, prayer flags and a second temple.", "Thangkas of the 21 Taras and the 35 Buddhas in 成就苑.", "Temple News boards along the walks.", "Two more thangkas in every hall.", "Zoom sessions are listed in Temple News, with Join on the hall’s cushions."],
      'zh-Hant': ["右上角新增按鈕，可回到開始畫面。", "崖寺擴建：紅色屋頂、經幡與第二座寺院。", "成就苑新掛二十一度母與三十五佛唐卡。", "步道旁新立「寺院消息」公告亭。", "每座殿多兩幅唐卡。", "Zoom 共修列在「寺院消息」，在殿內蒲團上即可加入。"],
      'zh-Hans': ["右上角新增按钮，可回到开始画面。", "崖寺扩建：红色屋顶、经幡与第二座寺院。", "成就苑新挂二十一度母与三十五佛唐卡。", "步道旁新立“寺院消息”公告亭。", "每座殿多两幅唐卡。", "Zoom 共修列在“寺院消息”，在殿内蒲团上即可加入。"],
      ja: ["右上のボタンで開始画面に戻れます。", "崖の寺院が広がりました：赤い屋根、祈祷旗、二つめの寺院。", "成就苑に二十一ターラーと三十五仏のタンカ。", "参道沿いに「お寺のお知らせ」掲示亭。", "どのお堂もタンカが2幅増えました。", "Zoom の共修は「お寺のお知らせ」に載り、お堂の座布団から参加できます。"],
      ko: ["오른쪽 위 버튼으로 시작 화면으로 돌아갑니다.", "절벽 사원이 넓어졌습니다: 붉은 지붕, 기도 깃발, 두 번째 사원.", "성취원에 21 타라와 35불 탕카.", "산책길에 「사찰 소식」 게시정.", "모든 법당에 탕카 두 폭 추가.", "Zoom 법회는 「사찰 소식」에 실리고, 법당 방석에서 참여할 수 있습니다."],
      vi: ["Nút ở góc trên bên phải đưa bạn về màn hình bắt đầu.", "Chùa trên vách đá mở rộng: mái đỏ, cờ cầu nguyện và ngôi chùa thứ hai.", "Thangka 21 vị Tara và 35 vị Phật ở 成就苑.", "Bảng Tin tức chùa dọc các lối đi.", "Mỗi điện có thêm hai bức thangka.", "Buổi tu Zoom có trong Tin tức chùa; tham gia ngay trên bồ đoàn của điện."],
      th: ["ปุ่มมุมขวาบนพากลับไปหน้าจอเริ่มต้น", "วัดบนหน้าผาขยาย: หลังคาแดง ธงมนต์ และวัดหลังที่สอง", "ทังกาพระตารา 21 องค์และพระพุทธเจ้า 35 พระองค์ใน 成就苑", "ป้ายข่าวสารวัดริมทางเดิน", "ทุกวิหารมีทังกาเพิ่มสองผืน", "การปฏิบัติผ่าน Zoom อยู่ในข่าวสารวัด เข้าร่วมได้ที่เบาะในวิหาร"],
    },
  },
  {
    date: '2026-12-04',
    items: {
      en: ['In cultivation, the bottom bar now has the deity’s description and your prayer beads.', 'Flowers and trees in the gardens now last 7 days instead of 3.', 'Ringing the great bell on the west meadow, or striking a bowl bell in a hall, now earns 1 merit (once every 5 seconds).', 'What you carry (fruit, flowers, water, almonds, perfume) now stays with your account when you leave, and comes back on any device.'],
      'zh-Hant': ['修持時，下方選單新增聖像介紹與念珠。', '花園的花和果園的樹，現在可存留七天（原為三天）。', '敲響西邊草地上的梵鐘，或敲殿內的磬，現在可得 1 功德（每 5 秒一次）。', '身上帶的果、花、水、杏仁與香水，離開後仍留在你的帳號裡，換裝置登入也還在。'],
      'zh-Hans': ['修持时，下方菜单新增圣像介绍与念珠。', '花园的花和果园的树，现在可存留七天（原为三天）。', '敲响西边草地上的梵钟，或敲殿内的磬，现在可得 1 功德（每 5 秒一次）。', '身上带的果、花、水、杏仁与香水，离开后仍留在你的账号里，换设备登录也还在。'],
      ja: ['修行中、下のメニューに尊像の解説と数珠が加わりました。', '花園の花と果樹園の木が、3日から7日もつようになりました。', '西の草地の梵鐘を撞くか、お堂の磬を打つと、功徳が1入るようになりました（5秒に1回）。', '持っている実・花・水・アーモンド・香水は、離れてもアカウントに残り、どの端末でも戻ってきます。'],
      ko: ['수행 중 아래 메뉴에 존상 설명과 염주가 추가되었습니다.', '꽃밭의 꽃과 과수원의 나무가 이제 3일이 아닌 7일 동안 남아 있습니다.', '서쪽 풀밭의 범종을 치거나 법당의 발우종을 치면 이제 공덕 1을 얻습니다(5초에 한 번).', '들고 있는 열매, 꽃, 물, 아몬드, 향수가 이제 떠나도 계정에 남아 어느 기기에서든 다시 돌아옵니다.'],
      vi: ['Khi tu tập, thanh menu bên dưới có thêm phần giới thiệu tôn tượng và tràng hạt.', 'Hoa và cây trong vườn nay tồn tại 7 ngày thay vì 3 ngày.', 'Thỉnh đại hồng chung trên đồng cỏ phía tây, hoặc đánh chuông bát trong điện, nay được 1 công đức (mỗi 5 giây một lần).', 'Những gì bạn mang theo (quả, hoa, nước, hạnh nhân, nước hoa) nay vẫn giữ trong tài khoản khi bạn rời đi, và trở lại trên mọi thiết bị.'],
      th: ['ระหว่างบำเพ็ญ เมนูด้านล่างมีคำอธิบายของพระและลูกประคำเพิ่มเข้ามา', 'ดอกไม้และต้นไม้ในสวนตอนนี้อยู่ได้ 7 วัน จากเดิม 3 วัน', 'ตีระฆังใหญ่ที่ทุ่งหญ้าทางตะวันตก หรือตีขันระฆังในวิหาร ตอนนี้ได้บุญ 1 (ทุก 5 วินาที)', 'สิ่งที่คุณถืออยู่ (ผลไม้ ดอกไม้ น้ำ อัลมอนด์ น้ำหอม) ตอนนี้ยังอยู่กับบัญชีของคุณเมื่อออกไป และกลับมาบนทุกอุปกรณ์'],
    },
  },
  {
    date: '2026-12-03',
    items: {
      en: [
        'Cultivation: kneel on a hall cushion, choose a deity, and enter a starry void where light flows from its forehead into yours.',
        'Thangkas matched to each hall’s deities, and the Diamond and Womb Realm mandalas behind 東密殿’s altar.',
        'A Bhutanese-style temple rising on the waterfall’s cliff (still being built), and lookouts up the gorge with halls to sit in.',
        'Small birds fly about and rest on the roofs.',
        'Faster loading into the temple.',
      ],
      'zh-Hant': ['修持：跪坐殿中蒲團，選擇一尊聖像，進入星空虛空，觀想光從聖像額間流入你的額間。', '各殿唐卡與本尊相應；東密殿佛壇後懸掛金剛界、胎藏界曼荼羅。', '瀑布崖壁上興建不丹式寺院（施工中），峽谷上有觀景台與可坐的小堂。', '小鳥四處飛翔，停歇在屋頂上。', '進入寺院更快。'],
      'zh-Hans': ['修持：跪坐殿中蒲团，选择一尊圣像，进入星空虚空，观想光从圣像额间流入你的额间。', '各殿唐卡与本尊相应；东密殿佛坛后悬挂金刚界、胎藏界曼荼罗。', '瀑布崖壁上兴建不丹式寺院（施工中），峡谷上有观景台与可坐的小堂。', '小鸟四处飞翔，停歇在屋顶上。', '进入寺院更快。'],
      ja: ['修行：堂の座布団に正座して尊像を選ぶと、星空の虚空へ。尊像の額から光があなたの額へ流れ込みます。', '各堂の本尊に合わせたタンカ、東密殿の須弥壇の後ろに金剛界・胎蔵界曼荼羅。', '滝の崖にブータン様式の寺院を建設中。峡谷には座れるお堂のある展望台。', '小鳥が飛び回り、屋根で羽を休めます。', '寺院に入るまでが速くなりました。'],
      ko: ['수행: 법당 방석에 꿇어앉아 존상을 고르면 별빛 가득한 허공으로 들어가, 존상의 이마에서 당신의 이마로 빛이 흘러듭니다.', '각 법당의 본존에 맞춘 탕카, 동밀전 불단 뒤에 금강계·태장계 만다라.', '폭포 절벽에 부탄 양식 사원을 짓는 중이며, 협곡 위에 앉을 수 있는 전각이 있는 전망대가 생겼습니다.', '작은 새들이 날아다니고 지붕 위에서 쉽니다.', '사원에 들어가는 속도가 빨라졌습니다.'],
      vi: ['Tu tập: quỳ trên bồ đoàn trong điện, chọn một vị tôn và bước vào hư không đầy sao, nơi ánh sáng từ trán tôn tượng chảy vào trán bạn.', 'Tranh thangka hợp với chư tôn của từng điện; mạn-đà-la Kim Cang Giới và Thai Tạng Giới sau bàn thờ Đông Mật điện.', 'Một ngôi chùa kiểu Bhutan đang được xây trên vách thác, cùng các đài ngắm cảnh trong hẻm núi có điện nhỏ để ngồi.', 'Chim nhỏ bay lượn và đậu trên mái nhà.', 'Vào chùa nhanh hơn.'],
      th: ['การบำเพ็ญ: คุกเข่าบนเบาะในวิหาร เลือกพระองค์หนึ่ง แล้วเข้าสู่ความว่างที่เต็มไปด้วยดวงดาว แสงไหลจากหน้าผากของพระสู่หน้าผากของคุณ', 'ทังกาที่ตรงกับพระประธานของแต่ละวิหาร และมณฑลวัชรธาตุกับครรภธาตุหลังแท่นบูชาของวิหารตงมี่', 'วัดแบบภูฏานกำลังสร้างบนหน้าผาน้ำตก และจุดชมวิวในหุบเขาที่มีศาลาให้นั่ง', 'นกตัวเล็กบินไปมาและเกาะพักบนหลังคา', 'เข้าวัดได้เร็วขึ้น'],
    },
  },
  {
    date: '2026-12-02',
    items: {
      en: ['Plant the gardens: buy seeds with merit at the seed hut; flowers bloom in an hour and trees bear fruit.', 'Make perfume from an almond and a flower.', '528 Hz meditation music in the chant list, and in the cave.', 'Phones no longer run out of memory flying in.'],
      'zh-Hant': ['種花園：在種子小屋以功德購買種子；花一小時開放，樹會結果。', '以一顆杏仁和一朵花製作香水。', '梵唄清單與山洞中加入 528 Hz 冥想音樂。', '手機飛入時不再耗盡記憶體。'],
      'zh-Hans': ['种花园：在种子小屋以功德购买种子；花一小时开放，树会结果。', '以一颗杏仁和一朵花制作香水。', '梵呗清单与山洞中加入 528 Hz 冥想音乐。', '手机飞入时不再耗尽内存。'],
      ja: ['庭に種を植えよう：種小屋で功徳と引き換えに種を買えます。花は1時間で咲き、木は実をつけます。', 'アーモンド1つと花1輪で香水を作れます。', '読経リストと洞窟に528 Hzの瞑想音楽。', 'スマートフォンで飛来中にメモリ不足にならなくなりました。'],
      ko: ['정원 가꾸기: 씨앗 오두막에서 공덕으로 씨앗을 사세요. 꽃은 한 시간 만에 피고 나무는 열매를 맺습니다.', '아몬드 하나와 꽃 한 송이로 향수를 만듭니다.', '염불 목록과 동굴에 528 Hz 명상 음악.', '휴대폰에서 날아 들어올 때 메모리가 부족해지지 않습니다.'],
      vi: ['Trồng vườn: mua hạt giống bằng công đức ở chòi hạt giống; hoa nở sau một giờ, cây ra quả.', 'Làm nước hoa từ một hạt hạnh nhân và một bông hoa.', 'Nhạc thiền 528 Hz trong danh sách tụng niệm và trong hang động.', 'Điện thoại không còn hết bộ nhớ khi bay vào.'],
      th: ['ปลูกสวน: ซื้อเมล็ดด้วยบุญที่กระท่อมเมล็ดพันธุ์ ดอกไม้บานในหนึ่งชั่วโมง ต้นไม้ออกผล', 'ทำน้ำหอมจากอัลมอนด์หนึ่งเม็ดกับดอกไม้หนึ่งดอก', 'ดนตรีสมาธิ 528 Hz ในรายการบทสวดและในถ้ำ', 'โทรศัพท์ไม่หน่วยความจำเต็มอีกต่อไปขณะบินเข้า'],
    },
  },
  {
    date: '2026-12-01',
    items: {
      en: ['Sixty-five chants in folders, and the Buddhist canon on the sutra shelf.', 'Thangkas in the halls: six to a hall, press E to see one whole.', 'No more black screen while flying in.'],
      'zh-Hant': ['六十五首梵唄分類成資料夾，經架上可閱讀大藏經。', '殿內懸掛唐卡，每殿六幅，按 E 觀看全幅。', '飛入時不再黑屏。'],
      'zh-Hans': ['六十五首梵呗分类成文件夹，经架上可阅读大藏经。', '殿内悬挂唐卡，每殿六幅，按 E 观看全幅。', '飞入时不再黑屏。'],
      ja: ['65曲の読経をフォルダに整理、経棚で大蔵経を読めます。', '各堂にタンカを6幅。Eで全体を見られます。', '飛来中に画面が真っ暗にならなくなりました。'],
      ko: ['65곡의 염불을 폴더로 정리하고, 경전 서가에서 대장경을 읽을 수 있습니다.', '법당마다 탕카 여섯 폭, E를 눌러 전체를 봅니다.', '날아 들어올 때 화면이 검게 변하지 않습니다.'],
      vi: ['Sáu mươi lăm bài tụng xếp theo thư mục, và Đại tạng kinh trên kệ kinh.', 'Tranh thangka trong các điện: sáu bức mỗi điện, nhấn E để xem trọn bức.', 'Không còn màn hình đen khi bay vào.'],
      th: ['บทสวดหกสิบห้าบทจัดเป็นโฟลเดอร์ และพระไตรปิฎกบนชั้นพระสูตร', 'ทังกาในวิหาร วิหารละหกผืน กด E เพื่อดูเต็มผืน', 'ไม่มีจอดำขณะบินเข้าอีกต่อไป'],
    },
  },
  {
    date: '2026-11-30',
    items: {
      en: ['Five servers of 50, each with its own lamps, offerings, gardens and flags; pick one on the start page.', 'Wider halls: four rows of twelve cushions, with room for a full prostration.', 'Three deities in most halls, and Garuda’s prayer-flag ceremony.', 'Report bugs and suggestions from Settings.'],
      'zh-Hant': ['五個伺服器，各容納 50 人，各有自己的燈、供品、花園與經幡；在開始頁選擇。', '大殿加寬：四排、每排十二個蒲團，足以行大禮拜。', '多數殿內供奉三尊聖像；新增大鵬金翅鳥經幡儀式。', '可在設定中回報錯誤與建議。'],
      'zh-Hans': ['五个服务器，各容纳 50 人，各有自己的灯、供品、花园与经幡；在开始页选择。', '大殿加宽：四排、每排十二个蒲团，足以行大礼拜。', '多数殿内供奉三尊圣像；新增大鹏金翅鸟经幡仪式。', '可在设置中反馈错误与建议。'],
      ja: ['50人ずつ5つのサーバー。灯明・供物・庭・経旗はサーバーごと。開始ページで選べます。', 'お堂を広く：座布団12枚を4列、五体投地ができる間隔で。', 'ほとんどのお堂に三尊、ガルーダの経旗の儀式。', '設定から不具合や提案を送れます。'],
      ko: ['50명씩 다섯 서버, 서버마다 등·공양물·정원·경번이 따로 있으며 시작 화면에서 고릅니다.', '법당을 넓혀 방석 열두 개씩 네 줄, 오체투지를 할 공간이 있습니다.', '대부분의 법당에 세 분의 존상, 가루다 경번 의식.', '설정에서 버그와 제안을 보낼 수 있습니다.'],
      vi: ['Năm máy chủ, mỗi máy 50 người, mỗi máy có đèn, phẩm vật, vườn và cờ riêng; chọn ở trang bắt đầu.', 'Điện rộng hơn: bốn hàng, mỗi hàng mười hai bồ đoàn, đủ chỗ đại lễ bái.', 'Phần lớn các điện thờ ba vị tôn, và nghi lễ cờ kinh Garuda.', 'Gửi lỗi và góp ý trong Cài đặt.'],
      th: ['ห้าเซิร์ฟเวอร์ เซิร์ฟเวอร์ละ 50 คน แต่ละแห่งมีประทีป เครื่องบูชา สวน และธงของตนเอง เลือกได้ที่หน้าเริ่มต้น', 'วิหารกว้างขึ้น: เบาะสี่แถว แถวละสิบสอง มีที่พอสำหรับกราบอัษฎางค์', 'วิหารส่วนใหญ่มีพระสามองค์ และพิธีธงมนตร์ครุฑ', 'แจ้งข้อผิดพลาดและข้อเสนอแนะได้ในการตั้งค่า'],
    },
  },
  {
    date: '2026-11-29',
    items: {
      en: ['Signposts at the path forks, lit at night.', 'Prostrations earn merit when you face a hall, a statue or the Mountain Gate.', 'The Chenlin six-syllable mantra is the default chant.'],
      'zh-Hant': ['岔路口設有路標，夜間點燈。', '面向殿堂、聖像或山門行大禮拜可得功德。', '辰霖六字大明咒成為預設梵唄。'],
      'zh-Hans': ['岔路口设有路标，夜间点灯。', '面向殿堂、圣像或山门行大礼拜可得功德。', '辰霖六字大明咒成为默认梵呗。'],
      ja: ['分かれ道に道標、夜は灯りがともります。', 'お堂・尊像・山門に向かって五体投地をすると功徳が得られます。', '辰霖の六字大明呪が既定の読経に。'],
      ko: ['갈림길에 이정표, 밤에는 불이 켜집니다.', '법당·존상·산문을 향해 오체투지하면 공덕을 얻습니다.', '진림 육자대명주가 기본 염불이 되었습니다.'],
      vi: ['Biển chỉ đường ở các ngã rẽ, thắp sáng ban đêm.', 'Đại lễ bái hướng về điện, tôn tượng hoặc Sơn môn sẽ được công đức.', 'Lục tự Đại minh chú Thần Lâm là bài tụng mặc định.'],
      th: ['ป้ายบอกทางที่ทางแยก มีไฟตอนกลางคืน', 'กราบอัษฎางค์หันไปทางวิหาร พระ หรือประตูภูเขา จะได้บุญ', 'มนตร์หกพยางค์ของเฉินหลินเป็นบทสวดเริ่มต้น'],
    },
  },
  {
    date: '2026-11-28',
    items: {
      en: ['Accounts and sign-in, the garden and orchard, and water offerings.', 'Help lecterns, boarding the great prayer wheels, and three more languages.'],
      'zh-Hant': ['帳號與登入、花園與果園、供水。', '說明經台、登上大轉經輪，並新增三種語言。'],
      'zh-Hans': ['账号与登录、花园与果园、供水。', '说明经台、登上大转经轮，并新增三种语言。'],
      ja: ['アカウントとログイン、庭と果樹園、お水の供養。', '案内の経机、大マニ車に乗れるように、言語を3つ追加。'],
      ko: ['계정과 로그인, 정원과 과수원, 정수 공양.', '안내 경상, 큰 마니차 타기, 언어 세 가지 추가.'],
      vi: ['Tài khoản và đăng nhập, vườn hoa và vườn cây ăn quả, cúng nước.', 'Bục hướng dẫn, lên đại luân xa kinh, và thêm ba ngôn ngữ.'],
      th: ['บัญชีและการเข้าสู่ระบบ สวนดอกไม้และสวนผลไม้ และการถวายน้ำ', 'แท่นคำแนะนำ การขึ้นกงล้อมนตร์ใหญ่ และเพิ่มอีกสามภาษา'],
    },
  },
];
