/**
 * 最新更新: the start page's log of what's new, a day at a time, newest first. Only what a visitor would notice and care
 * about (new places, new things to do, big fixes), a line each, in every language (English when one is missing).
 * Add a day at the top when a push brings something worth telling.
 */
export interface ChangeDay { date: string; items: Record<string, string[]> & { en: string[] } }

export const CHANGELOG: ChangeDay[] = [
  {
    date: '2026-12-07',
    items: {
      en: ['A new hall behind the Guanyin Hall: the Kalachakra Hall. Its statue is still being made.', 'In 西密苑, Vajrapani now stands where Mahasthamaprapta stood.', 'The brook now flows round the north-west corner, like the east river round the north-east. Ruyi Pagoda has moved out of its way.', 'Fruit trees now bear 20 fruit instead of 10. Each one someone picks earns the planter 10 merit.', 'Phones: fewer crashes on long visits, statues load faster, and the Milky Way is sharper.', 'iPhone sound now plays like music, even with the silent switch on, and comes back after a call.', 'If a browser has 3D drawing turned off, the start page now says what to turn on.'],
      'zh-Hant': ['觀音殿後方新建時輪金剛殿，聖像仍在製作中。', '西密苑原立大勢至菩薩之處，現在改立金剛手菩薩。', '小溪改由西北角繞行，與東邊的河繞過東北角相互對稱；如意塔也移開讓路。', '果樹現在結 20 顆果（原為 10 顆），每被摘一顆，種的人得 10 功德。', '手機：久留時較少當機，聖像載入更快，銀河也更清晰。', 'iPhone 的聲音現在以音樂方式播放，靜音開關打開時也聽得到，通話後會恢復。', '瀏覽器若關閉了 3D 繪圖，開始畫面會說明要開啟哪一項。'],
      'zh-Hans': ['观音殿后方新建时轮金刚殿，圣像仍在制作中。', '西密苑原立大势至菩萨之处，现在改立金刚手菩萨。', '小溪改由西北角绕行，与东边的河绕过东北角相互对称；如意塔也移开让路。', '果树现在结 20 颗果（原为 10 颗），每被摘一颗，种的人得 10 功德。', '手机：久留时较少崩溃，圣像加载更快，银河也更清晰。', 'iPhone 的声音现在以音乐方式播放，静音开关打开时也听得到，通话后会恢复。', '浏览器若关闭了 3D 绘图，开始画面会说明要开启哪一项。'],
      ja: ['観音殿の後ろに時輪金剛殿ができました。尊像は制作中です。', '西密苑では、大勢至菩薩のいた場所に金剛手菩薩が立ちます。', '小川は北西の角を回るようになり、北東の角を回る東の川と対になりました。如意塔は場所を移りました。', '果樹の実が10個から20個になりました。1つ摘まれるごとに、植えた人に功徳が10入ります。', 'スマートフォン：長く滞在しても落ちにくくなり、尊像の読み込みが速く、天の川もくっきりしました。', 'iPhone の音は音楽として再生されるようになり、消音スイッチがオンでも聞こえ、通話のあとも戻ります。', 'ブラウザで 3D 描画が切られていると、開始画面で何をオンにすればよいか案内します。'],
      ko: ['관음전 뒤에 시륜금강전이 새로 생겼습니다. 존상은 아직 만드는 중입니다.', '서밀원에서 대세지보살이 서 있던 자리에 이제 금강수보살이 섭니다.', '시냇물이 이제 북서쪽 모퉁이를 돌아 흐르며, 북동쪽 모퉁이를 도는 동쪽 강과 짝을 이룹니다. 여의탑은 자리를 옮겼습니다.', '과일나무에 이제 열매가 10개가 아닌 20개 열립니다. 하나 따일 때마다 심은 사람이 공덕 10을 얻습니다.', '휴대폰: 오래 머물러도 덜 멈추고, 존상이 더 빨리 뜨며, 은하수가 더 선명합니다.', 'iPhone 소리가 이제 음악처럼 재생되어 무음 스위치를 켜도 들리고, 통화 후에도 다시 나옵니다.', '브라우저에서 3D 그리기가 꺼져 있으면, 시작 화면에서 무엇을 켜야 하는지 알려 줍니다.'],
      vi: ['Một điện mới sau điện Quán Âm: điện Thời Luân Kim Cang. Tôn tượng vẫn đang được làm.', 'Ở Tây Mật uyển, Kim Cang Thủ Bồ Tát nay đứng ở chỗ của Đại Thế Chí Bồ Tát.', 'Con suối nay chảy vòng qua góc tây bắc, đối xứng với con sông phía đông vòng qua góc đông bắc. Tháp Như Ý đã dời chỗ.', 'Cây ăn quả nay có 20 quả thay vì 10. Mỗi quả được hái, người trồng được 10 công đức.', 'Điện thoại: ít bị văng hơn khi ở lâu, tôn tượng tải nhanh hơn và dải Ngân Hà rõ nét hơn.', 'Âm thanh trên iPhone nay phát như nhạc, nghe được cả khi bật công tắc im lặng, và trở lại sau cuộc gọi.', 'Nếu trình duyệt tắt vẽ 3D, trang bắt đầu sẽ cho biết cần bật gì.'],
      th: ['วิหารใหม่หลังวิหารกวนอิม: วิหารกาลจักร พระรูปยังอยู่ระหว่างการสร้าง', 'ใน 西密苑 พระวัชรปาณีประดิษฐานแทนที่พระมหาสถามปราปต์', 'ลำธารตอนนี้ไหลอ้อมมุมตะวันตกเฉียงเหนือ คู่กับแม่น้ำฝั่งตะวันออกที่อ้อมมุมตะวันออกเฉียงเหนือ เจดีย์หรูอี้ย้ายที่ให้', 'ต้นไม้ผลตอนนี้มีผล 20 ผล จากเดิม 10 ผล ทุกผลที่มีคนเก็บ ผู้ปลูกได้บุญ 10', 'โทรศัพท์: อยู่นานแล้วค้างน้อยลง พระรูปโหลดเร็วขึ้น และทางช้างเผือกคมชัดขึ้น', 'เสียงบน iPhone ตอนนี้เล่นแบบเพลง ได้ยินแม้เปิดสวิตช์ปิดเสียง และกลับมาหลังวางสาย', 'หากเบราว์เซอร์ปิดการวาด 3D หน้าเริ่มต้นจะบอกว่าต้องเปิดอะไร'],
    },
  },
  {
    date: '2026-12-06',
    items: {
      en: ['Live Zoom sessions now fill the whole window on phones and computers. A shared screen is shown as large as fits, with the speaker beside it, under it, or in its corner.', 'Phones held sideways: the start page, settings, chants, hall messages, the lamp wall, the deity menu, cultivation and perfume-making now fit the screen.', 'Two new statues: Four-Armed Chenrezig and Thousand-Armed Chenrezig.', 'A compass ring appears under you when you stand still (Settings), now inside halls too, with south glowing.', 'The orchard has three more columns of trees to the east; the flower garden has nine beds with walks between them.', 'The prayer-flag huts are marked on the map, and Fast travel goes there.', 'Smoother frame rate, and fixes for older iPhones and browsers that could not open the temple.'],
      'zh-Hant': ['直播（Zoom）現在在手機與電腦上都佔滿整個視窗；分享的畫面會盡量放大，講者影像在旁邊、下方或角落。', '手機橫放時，開始畫面、設定、梵唄、殿堂訊息、燈牆、聖像選單、修持與製作香水的畫面都已調整為合於螢幕。', '新增兩尊聖像：四臂觀音與千手千眼觀世音菩薩。', '站定時腳下會出現指南環（可在設定中開關），現在殿內也有，南方會發光。', '果園東側多了三排樹位；花園有九個花圃，中間有步道相隔。', '地圖上標出經幡小屋，快速移動也可前往。', '畫面更流暢，並修正部分舊款 iPhone 與舊瀏覽器無法進入的問題。'],
      'zh-Hans': ['直播（Zoom）现在在手机与电脑上都占满整个窗口；共享的画面会尽量放大，讲者影像在旁边、下方或角落。', '手机横放时，开始画面、设置、梵呗、殿堂消息、灯墙、圣像菜单、修持与制作香水的画面都已调整为适合屏幕。', '新增两尊圣像：四臂观音与千手千眼观世音菩萨。', '站定时脚下会出现指南环（可在设置中开关），现在殿内也有，南方会发光。', '果园东侧多了三排树位；花园有九个花圃，中间有步道相隔。', '地图上标出经幡小屋，快速移动也可前往。', '画面更流畅，并修正部分旧款 iPhone 与旧浏览器无法进入的问题。'],
      ja: ['Zoom のライブは、スマートフォンでもパソコンでも画面いっぱいに表示されるようになりました。共有画面はできるだけ大きく、話者の映像はその横・下・隅に出ます。', 'スマートフォンを横向きにしたとき、開始画面・設定・梵唄・お堂の案内・灯明の壁・尊像メニュー・修行・香水づくりが画面に収まるようになりました。', '新しい尊像が二体：四臂観音と千手千眼観世音菩薩。', '立ち止まると足もとに方位の輪が出ます（設定で切り替え）。お堂の中でも出るようになり、南が光ります。', '果樹園の東側に木の区画が三列増え、花園は九つの花壇とその間の小道になりました。', '祈祷旗の小屋が地図に表示され、ファストトラベルでも行けます。', '動きがより滑らかになり、古い iPhone や古いブラウザで開けなかった不具合を直しました。'],
      ko: ['Zoom 라이브가 이제 휴대폰과 컴퓨터 모두에서 창 전체를 채웁니다. 공유 화면은 가능한 한 크게, 발표자 화면은 그 옆이나 아래, 또는 모서리에 표시됩니다.', '휴대폰을 가로로 들었을 때 시작 화면, 설정, 범패, 전각 안내, 등불 벽, 존상 메뉴, 수행, 향수 만들기가 화면에 맞게 표시됩니다.', '새 존상 두 분: 사비관음과 천수천안관세음보살.', '가만히 서 있으면 발밑에 나침반 고리가 나타납니다(설정에서 켜고 끔). 이제 전각 안에서도 보이며 남쪽이 빛납니다.', '과수원 동쪽에 나무 자리가 세 줄 늘었고, 꽃밭은 아홉 개의 화단과 그 사이 길로 바뀌었습니다.', '기도 깃발 오두막이 지도에 표시되고, 빠른 이동으로도 갈 수 있습니다.', '화면이 더 부드러워졌고, 오래된 iPhone과 브라우저에서 열리지 않던 문제를 고쳤습니다.'],
      vi: ['Các buổi Zoom trực tiếp nay chiếm trọn cửa sổ trên điện thoại và máy tính. Màn hình được chia sẻ hiện lớn nhất có thể, hình người nói nằm bên cạnh, bên dưới hoặc ở góc.', 'Khi cầm ngang điện thoại, trang bắt đầu, cài đặt, phạm bối, lời giới thiệu các điện, tường đèn, trình đơn tôn tượng, tu tập và làm nước hoa nay vừa với màn hình.', 'Hai tôn tượng mới: Quán Âm Tứ Thủ và Thiên Thủ Thiên Nhãn Quán Thế Âm Bồ Tát.', 'Khi đứng yên, một vòng la bàn hiện dưới chân bạn (bật tắt trong Cài đặt), nay có cả trong các điện, hướng nam phát sáng.', 'Vườn cây ăn quả có thêm ba hàng cây ở phía đông; vườn hoa có chín luống với lối đi ở giữa.', 'Các chòi cờ cầu nguyện được đánh dấu trên bản đồ, và có thể đến bằng Di chuyển nhanh.', 'Hình ảnh mượt hơn, và đã sửa lỗi khiến iPhone và trình duyệt đời cũ không mở được ngôi chùa.'],
      th: ['การถ่ายทอดสดทาง Zoom ตอนนี้แสดงเต็มหน้าต่างทั้งบนโทรศัพท์และคอมพิวเตอร์ หน้าจอที่แชร์จะแสดงใหญ่ที่สุดเท่าที่ทำได้ โดยภาพผู้พูดอยู่ด้านข้าง ด้านล่าง หรือที่มุม', 'เมื่อถือโทรศัพท์แนวนอน หน้าเริ่มต้น การตั้งค่า บทสวด ข้อความของวิหาร ผนังประทีป เมนูพระ การบำเพ็ญ และการทำน้ำหอม ตอนนี้พอดีกับหน้าจอแล้ว', 'พระรูปใหม่สององค์: พระอวโลกิเตศวรสี่กร และพระอวโลกิเตศวรพันกรพันเนตร', 'เมื่อยืนนิ่ง จะมีวงเข็มทิศปรากฏใต้เท้า (เปิดปิดได้ในการตั้งค่า) ตอนนี้ใช้ได้ในวิหารด้วย และทิศใต้จะเรืองแสง', 'สวนผลไม้มีแถวต้นไม้เพิ่มอีกสามแถวทางทิศตะวันออก สวนดอกไม้มีเก้าแปลงพร้อมทางเดินคั่น', 'กระท่อมธงมนต์แสดงบนแผนที่ และเดินทางด่วนไปที่นั่นได้', 'ภาพลื่นไหลขึ้น และแก้ปัญหาที่ iPhone และเบราว์เซอร์รุ่นเก่าเปิดวัดไม่ได้'],
    },
  },
  {
    date: '2026-12-05',
    items: {
      en: ['A new button at the top right (the circular arrow) takes you back to the start screen.', 'The Bhutanese temple on the waterfall’s cliff grows: red roofs, prayer flags, a timber stair, a small hall with seats in the cliff, and a second temple behind the tower, reached by a path from its back door (seen from outside for now).', 'Seeds: each person may now hold up to 3 flower seeds and 1 tree seed, and plant as many a day.', 'The start screen runs more smoothly on computers.', 'In 成就苑, a pair of thangkas now hangs behind the altar: the 21 Taras and the 35 Buddhas.', 'Ten Temple News boards in the Chinese style stand along the walks (walk up and press E to read); the map board is rebuilt to match.', 'A pair of steles at each gate of the stupa court, and the Victorious Peace Wish-Fulfilling Stupa’s name on a plaque over every gate.', 'Every hall has two more thangkas, on the entrance wall either side of the door; the sutra shelves have moved into the corners.', 'Live sessions on Zoom: each one is listed in Temple News, and 20 minutes before it starts, Join appears on the cushions of its hall.', 'Thangkas now load as you come near, so the temple opens faster on phones.', 'In a Zoom session, a curved “Zoom” pane floats before your figure’s face, so everyone can see you’re in it.', 'When the host shares their screen, the meeting window grows to show it large (the button in its title bar switches between big and small).', 'The timber stair up the waterfall’s cliff, from the lookout to the hanging terrace, can now be climbed all the way (it was blocked partway).'],
      'zh-Hant': ['右上角新增按鈕（圓形箭頭），可回到開始畫面。', '瀑布崖壁上的不丹式寺院擴建：紅色屋頂、經幡、木梯、崖間可坐的小堂，以及塔樓後方的另一座寺院，由塔樓後門的小徑通往（目前只能從外觀看）。', '種子：每人最多可持有 3 顆花種、1 顆樹種，每天也最多種下這麼多。', '開始畫面在電腦上更流暢。', '成就苑佛壇後方新掛一對唐卡：二十一度母與三十五佛。', '步道旁新立十座中式「寺院消息」公告亭（走近按 E 閱讀）；地圖看板也改為同樣式。', '尊勝和平滿願寶塔院的每座門前立一對石碑，每座門的橫樑上掛上寶塔名匾。', '每座殿入口牆的門兩側各新掛一幅唐卡；經書架移到殿內角落。', 'Zoom 線上共修：每場都列在「寺院消息」中，開始前 20 分鐘，在該殿的蒲團上會出現「加入」。', '唐卡改為走近時才載入，手機進入寺院更快。', '參加 Zoom 共修時，人物面前會浮現一片弧形的「Zoom」面板，大家都看得出你正在共修。', '主持人分享螢幕時，會議視窗會自動放大顯示（標題列的按鈕可切換大小）。', '瀑布崖壁上從觀景台通往懸空平台的木梯，現在可以一路走上去（原本半途受阻）。'],
      'zh-Hans': ['右上角新增按钮（圆形箭头），可回到开始画面。', '瀑布崖壁上的不丹式寺院扩建：红色屋顶、经幡、木梯、崖间可坐的小堂，以及塔楼后方的另一座寺院，由塔楼后门的小径通往（目前只能从外观看）。', '种子：每人最多可持有 3 颗花种、1 颗树种，每天也最多种下这么多。', '开始画面在电脑上更流畅。', '成就苑佛坛后方新挂一对唐卡：二十一度母与三十五佛。', '步道旁新立十座中式“寺院消息”公告亭（走近按 E 阅读）；地图看板也改为同样式。', '尊胜和平满愿宝塔院的每座门前立一对石碑，每座门的横梁上挂上宝塔名匾。', '每座殿入口墙的门两侧各新挂一幅唐卡；经书架移到殿内角落。', 'Zoom 线上共修：每场都列在“寺院消息”中，开始前 20 分钟，在该殿的蒲团上会出现“加入”。', '唐卡改为走近时才加载，手机进入寺院更快。', '参加 Zoom 共修时，人物面前会浮现一片弧形的“Zoom”面板，大家都看得出你正在共修。', '主持人分享屏幕时，会议窗口会自动放大显示（标题栏的按钮可切换大小）。', '瀑布崖壁上从观景台通往悬空平台的木梯，现在可以一路走上去（原本半途受阻）。'],
      ja: ['右上の新しいボタン（円い矢印）で開始画面に戻れます。', '滝の崖のブータン様式の寺院が広がりました：赤い屋根、祈祷旗、木の階段、崖の中の座れる小堂、そして塔の裏手にもう一つの寺院。塔の裏口から小道が続きます（今は外から眺めるだけ）。', '種：一人が持てるのは花の種3つ・木の種1つまで、1日に植えられるのも同じ数までになりました。', 'パソコンで開始画面がより滑らかに動くようになりました。', '成就苑の須弥壇の後ろに、二十一ターラーと三十五仏の一対のタンカが掛かりました。', '参道沿いに中国風の「お寺のお知らせ」掲示亭が10か所に立ちました（近づいて E で読めます）。地図の掲示板も同じ様式に。', '尊勝和平満願宝塔の院の各門に一対の石碑、各門の梁に宝塔の名の扁額。', 'どのお堂も入口の壁、扉の両側にタンカが1幅ずつ加わりました。経典の棚は隅に移りました。', 'Zoom のオンライン共修：各回が「お寺のお知らせ」に載り、開始20分前にそのお堂の座布団で「参加」が出ます。', 'タンカは近づいたときに読み込むようになり、スマートフォンで早く入れるようになりました。', 'Zoom の共修中は、人物の顔の前に弧を描く「Zoom」のパネルが浮かび、参加中だと皆にわかります。', '主催者が画面を共有すると、会議の窓が大きくなって見やすく表示されます（タイトルバーのボタンで大小を切り替え）。', '滝の崖の展望台から張り出しのテラスへ上る木の階段を、最後まで上れるようになりました（途中でふさがっていました）。'],
      ko: ['오른쪽 위의 새 버튼(둥근 화살표)으로 시작 화면으로 돌아갈 수 있습니다.', '폭포 절벽의 부탄 양식 사원이 넓어졌습니다: 붉은 지붕, 기도 깃발, 나무 계단, 절벽 속 앉을 수 있는 작은 전각, 그리고 탑 뒤편의 또 하나의 사원(탑 뒷문에서 길이 이어지며, 지금은 밖에서만 볼 수 있습니다).', '씨앗: 한 사람이 꽃씨 3개, 나무 씨앗 1개까지 가질 수 있고, 하루에 심을 수 있는 수도 같습니다.', '컴퓨터에서 시작 화면이 더 부드럽게 움직입니다.', '성취원 불단 뒤에 21 타라와 35불 탕카 한 쌍이 걸렸습니다.', '산책길을 따라 중국풍 「사찰 소식」 게시정 10곳이 생겼습니다(가까이 가서 E를 눌러 읽기). 지도 게시판도 같은 양식으로 바뀌었습니다.', '존승화평만원보탑 마당의 각 문 앞에 비석 한 쌍, 각 문의 들보에 보탑 이름 현판이 걸렸습니다.', '모든 법당의 입구 벽, 문 양옆에 탕카가 한 폭씩 더 걸렸습니다. 경전 서가는 모서리로 옮겼습니다.', "Zoom 온라인 법회: 각 법회가 「사찰 소식」에 실리며, 시작 20분 전 해당 법당의 방석에 '참여'가 나타납니다.", '탕카는 가까이 갈 때 불러오도록 바뀌어 휴대폰에서 사찰에 더 빨리 들어갑니다.', 'Zoom 법회 중에는 인물의 얼굴 앞에 휘어진 「Zoom」 패널이 떠 있어, 참여 중임을 모두가 알 수 있습니다.', '진행자가 화면을 공유하면 회의 창이 커져 크게 보여 줍니다(제목 표시줄의 버튼으로 크기 전환).', '폭포 절벽의 전망대에서 매달린 테라스로 오르는 나무 계단을 이제 끝까지 오를 수 있습니다(중간에 막혀 있었습니다).'],
      vi: ['Nút mới ở góc trên bên phải (mũi tên tròn) đưa bạn về màn hình bắt đầu.', 'Ngôi chùa kiểu Bhutan trên vách thác được mở rộng: mái đỏ, cờ cầu nguyện, cầu thang gỗ, một điện nhỏ có chỗ ngồi trong vách đá, và một ngôi chùa thứ hai sau tháp, có lối đi từ cửa sau của tháp (hiện chỉ ngắm từ bên ngoài).', 'Hạt giống: mỗi người giữ được tối đa 3 hạt hoa và 1 hạt cây, và mỗi ngày trồng được tối đa bấy nhiêu.', 'Màn hình bắt đầu chạy mượt hơn trên máy tính.', 'Ở 成就苑, một cặp thangka nay treo sau bàn thờ: 21 vị Tara và 35 vị Phật.', 'Mười bảng Tin tức chùa kiểu Trung Hoa dọc các lối đi (lại gần và nhấn E để đọc); bảng bản đồ cũng được làm lại cùng kiểu.', 'Một đôi bia đá ở mỗi cổng sân Tôn Thắng Hòa Bình Mãn Nguyện Bảo Tháp, và tấm biển tên bảo tháp trên mỗi cổng.', 'Mỗi điện có thêm hai bức thangka trên vách lối vào, hai bên cửa; kệ kinh đã dời vào các góc.', 'Buổi tu trực tuyến trên Zoom: mỗi buổi có trong Tin tức chùa, và 20 phút trước giờ bắt đầu, nút Tham gia hiện ra trên bồ đoàn của điện đó.', 'Thangka nay chỉ tải khi bạn lại gần, nên vào chùa nhanh hơn trên điện thoại.', 'Khi tham gia buổi tu trên Zoom, một tấm “Zoom” cong lơ lửng trước mặt nhân vật của bạn, để mọi người thấy bạn đang tham gia.', 'Khi chủ trì chia sẻ màn hình, cửa sổ họp sẽ phóng to để xem rõ (nút trên thanh tiêu đề chuyển giữa lớn và nhỏ).', 'Cầu thang gỗ trên vách thác, từ đài ngắm cảnh lên sân treo, nay đã leo được đến cùng (trước đây bị chắn giữa chừng).'],
      th: ['ปุ่มใหม่มุมขวาบน (ลูกศรวงกลม) พากลับไปหน้าจอเริ่มต้น', 'วัดแบบภูฏานบนหน้าผาน้ำตกขยายใหญ่ขึ้น: หลังคาสีแดง ธงมนต์ บันไดไม้ ศาลาเล็กในหน้าผาที่นั่งได้ และวัดอีกหลังหลังหอคอย มีทางเดินจากประตูหลังของหอคอย (ตอนนี้ชมได้จากภายนอกเท่านั้น)', 'เมล็ดพันธุ์: แต่ละคนถือได้สูงสุดเมล็ดดอกไม้ 3 เมล็ดและเมล็ดต้นไม้ 1 เมล็ด และปลูกได้วันละเท่านั้น', 'หน้าจอเริ่มต้นลื่นขึ้นบนคอมพิวเตอร์', 'ใน 成就苑 ทังกาคู่หนึ่งแขวนอยู่หลังแท่นบูชาแล้ว: พระตารา 21 องค์และพระพุทธเจ้า 35 พระองค์', 'ป้ายข่าวสารวัดแบบจีนสิบแห่งตั้งอยู่ริมทางเดิน (เดินเข้าไปใกล้แล้วกด E เพื่ออ่าน) ป้ายแผนที่ก็ทำใหม่ให้เข้ากัน', 'ศิลาจารึกคู่หนึ่งที่ประตูแต่ละด้านของลานเจดีย์ชัยชนะ สันติภาพ สมปรารถนา และป้ายชื่อเจดีย์เหนือประตูทุกบาน', 'ทุกวิหารมีทังกาเพิ่มอีกสองผืนบนผนังทางเข้า สองข้างประตู ชั้นพระคัมภีร์ย้ายไปไว้ที่มุม', 'การปฏิบัติออนไลน์ผ่าน Zoom: ทุกครั้งจะอยู่ในข่าวสารวัด และ 20 นาทีก่อนเริ่ม ปุ่มเข้าร่วมจะปรากฏบนเบาะของวิหารนั้น', 'ทังกาจะโหลดเมื่อคุณเข้าไปใกล้ จึงเข้าวัดบนโทรศัพท์ได้เร็วขึ้น', 'ระหว่างการปฏิบัติผ่าน Zoom จะมีแผง “Zoom” โค้งลอยอยู่หน้าตัวละครของคุณ ให้ทุกคนเห็นว่าคุณกำลังร่วมอยู่', 'เมื่อผู้นำแชร์หน้าจอ หน้าต่างประชุมจะขยายใหญ่ให้เห็นชัด (ปุ่มบนแถบชื่อสลับขนาดใหญ่และเล็ก)', 'บันไดไม้บนหน้าผาน้ำตก จากจุดชมวิวขึ้นสู่ลานแขวน ตอนนี้ขึ้นได้ตลอดทางแล้ว (เดิมติดอยู่กลางทาง)'],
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
