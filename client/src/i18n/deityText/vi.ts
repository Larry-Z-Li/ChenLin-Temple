/** Ba đoạn giới thiệu cho mỗi vị được thờ trong các điện. */
const vi: Record<string, string[]> = {
  avalokiteshvara: [
    'Quán Thế Âm Bồ Tát, nghĩa là “vị quán sát âm thanh của thế gian”, là bậc Bồ Tát đại từ đại bi. Phẩm Phổ Môn trong Kinh Pháp Hoa kể rằng Ngài tùy duyên hiện nhiều thân hình để cứu giúp chúng sinh. Ngài được kính yêu khắp Đông Á, Tây Tạng và Đông Nam Á; ở Trung Hoa, Việt Nam và nhiều nơi, Ngài thường hiện tướng dịu dàng của người nữ.',
    'Tượng thường đứng hoặc ngồi trên đài sen, gương mặt thanh thản, y phục bay nhẹ, trên mão báu có hóa Phật A Di Đà nhỏ. Ngài hay cầm cành dương liễu và bình nước cam lồ để rưới tắt khổ não chúng sinh. Cũng có tượng Thiên thủ Thiên nhãn hay Thập nhất diện, nhiều tay nhiều mắt để cứu giúp khắp mọi phương.',
    'Khi sợ hãi, bệnh tật, đau buồn hay gặp nạn, và để cầu gia đạo bình an, người ta niệm “Nam mô Quán Thế Âm Bồ Tát”, tụng Tâm Kinh hay Chú Đại Bi. Phật giáo Tây Tạng tôn kính Ngài là Chenrezig và trì chú sáu chữ “Om mani padme hum”.',
  ],
  cintamanicakra: [
    'Như Ý Luân Quán Âm là một thân biến hóa của Quán Thế Âm. Tên gọi nghĩa là “ngọc như ý và bánh xe pháp”: ngọc ban cho điều chúng sinh thật sự cần, bánh xe pháp xoay chuyển để giải thoát khổ. Ngài xuất phát từ Mật tông và được tôn kính ở Trung Hoa, Nhật Bản, Tây Tạng.',
    'Tượng thường ngồi thoải mái, một gối dựng lên, một tay chống má trong dáng trầm tư. Ngài có sáu tay, cầm ngọc như ý, hoa sen, bánh xe pháp và tràng hạt; các tay khác chạm đất hay đặt lên tòa, tỏ lòng bi lan khắp muôn phương. Sáu tay cũng được hiểu là cứu độ chúng sinh sáu đường.',
    'Người ta cầu Ngài về nhu cầu vật chất lẫn tinh thần: thoát nghèo khó, vượt khó khăn và có trí tuệ nhận ra điều thật sự quan trọng. Thần chú của Ngài được trì tụng để được che chở và trừ chướng ngại. Ngọc như ý cũng tượng trưng cho lòng từ bi và sự sáng suốt sẵn có nơi tâm.',
  ],
  chenrezig: [
    'Tứ Thủ Quán Âm là hình tướng của Quán Thế Âm mà người Tây Tạng gọi là Chenrezig, vị Bồ Tát đại bi được tôn kính nhất ở Tây Tạng, Bhutan, Nepal và Mông Cổ. Người Tây Tạng xem Ngài là đấng hộ trì xứ tuyết, và các đời Đạt Lai Lạt Ma được xem là hóa thân của Ngài.',
    'Tượng có thân màu trắng, ngồi kiết già trên hoa sen và vầng trăng. Hai tay đầu chắp trước ngực nâng viên ngọc như ý; tay phải phía trên cầm chuỗi pha lê, lần chuỗi trì chú cho chúng sinh; tay trái phía trên cầm hoa sen trắng, biểu trưng sự thanh tịnh mọc lên từ bùn mà không nhiễm. Tấm da nai trên vai trái gợi lòng hiền hòa; mũ báu, chuỗi ngọc và thiên y là trang nghiêm của Bồ Tát.',
    'Người ta trì tụng thần chú sáu âm Om Mani Padme Hum, được khắc trên đá, cuộn trong bánh xe cầu nguyện và in trên cờ khắp dãy Himalaya, nguyện cho mọi chúng sinh thoát khổ. Người ta cầu Ngài ban tâm hiền hậu và nhẫn nại, cầu cho người bệnh và người lâm chung, và cho lòng từ bi không mỏi mệt. Bốn tay được hiểu là bốn tâm vô lượng: từ, bi, hỷ, xả.',
  ],
  qianshou: [
    'Thiên Thủ Thiên Nhãn Quán Thế Âm là hình tướng Bồ Tát hiện ra để giữ trọn lời nguyện cứu độ mọi chúng sinh. Theo truyền thuyết Tây Tạng, thấy chúng sinh khổ đau vô tận, đầu Bồ Tát vỡ ra vì xót thương; Phật A Di Đà biến các mảnh thành mười một mặt, và nghìn tay mọc ra để cứu giúp mọi người cầu đến Ngài. Hình tướng này được tôn kính ở Trung Hoa, Nhật Bản, Hàn Quốc, Việt Nam và Tây Tạng.',
    'Tượng có vòng tay lớn xòe quanh thân như vầng hào quang, mỗi lòng bàn tay có một con mắt để thấy khổ đau ở bất cứ đâu. Hai tay chính chắp trước ngực; các tay khác cầm ngọc như ý, hoa sen, bình nước, chuỗi tràng, bánh xe pháp, cung tên và nhiều pháp khí cứu độ khác. “Nghìn” nghĩa là vô lượng: không chúng sinh nào nằm ngoài tầm cứu giúp của Bồ Tát.',
    'Người ta trì tụng Chú Đại Bi, do hình tướng này tuyên thuyết trong kinh cùng tên, để cầu chữa lành, che chở và sám hối lỗi lầm, và để nuôi lớn tấm lòng đáp lại mọi tiếng kêu cứu. Ở các chùa Việt Nam và Trung Hoa, Chú Đại Bi được tụng trong thời khóa công phu mỗi sáng, và nhiều gia đình trì tụng khi có bệnh tật hay hoạn nạn.',
  ],
  ragaraja: [
    'Ái Nhiễm Minh Vương (Rāgarāja) là một vị Minh Vương của Mật tông, tên nghĩa là “vua của tham ái”. Ngài dạy rằng ngay cả tình yêu và dục vọng mãnh liệt cũng có thể chuyển thành khát khao giác ngộ. Ở Nhật, Ngài được thờ trong Chân Ngôn tông và là vị hộ trì duyên lành, gia đạo.',
    'Tượng thân đỏ, mặt giận ba mắt, đội mão đầu sư tử, ngồi trên hoa sen đỏ. Ngài có sáu tay cầm chày kim cang, chuông, cung tên và hoa sen, một tay kết ấn phẫn nộ. Hào quang lửa sau lưng ví như mặt trời mọc, trước tòa thường đặt bình báu.',
    'Người ta cầu cho tình duyên hòa hợp, quan hệ tốt đẹp, sự nghiệp và phúc đức tăng trưởng. Yếu chỉ tu tập là chuyển chấp trước thành từ bi; hành giả trì chú của Ngài trước tượng. Tuy tướng dữ như mọi Minh Vương, Ngài là đại bi cắt đứt mê lầm.',
  ],
  cundi: [
    'Chuẩn Đề Phật Mẫu được tôn là “mẹ của bảy câu chi chư Phật”, một bậc từ bi. Ở Trung Hoa, Ngài được xem là hóa thân của Quán Thế Âm; ở Nhật gọi là Chuẩn Đề Quán Âm; Tây Tạng cũng thờ Ngài như bậc mẹ thanh tịnh.',
    'Tượng thân vàng ngồi trên hoa sen, mười tám tay và ba mắt. Các tay cầm hoa sen, ngọc như ý, chày kim cang, tràng hạt, kiếm, bình, búa, phướn và các pháp khí khác, hai tay kết ấn thuyết pháp. Nụ cười hiền, mão báu và nhiều cánh tay biểu thị cứu giúp khắp mọi phương.',
    'Chú Chuẩn Đề (“Nam mô táp đa nẩm, tam miệu tam bồ đà câu chi nẩm… Án, chiết lệ chủ lệ chuẩn đề ta bà ha”) là một trong những thần chú được trì tụng rộng rãi nhất ở Đông Á. Người ta cầu tâm thanh tịnh, được che chở trên đường tu, trừ chướng ngại và con cái khỏe mạnh.',
  ],
  kurukulla: [
    'Kurukullā, Tác Minh Phật Mẫu, là vị nữ Bổn tôn thân đỏ của Phật giáo Tây Tạng, một hiện thân của Độ Mẫu. Ngài gắn với sức mạnh của tình yêu và sự thu hút, được dùng để lợi ích chúng sinh, nghĩa là dẫn tâm người về lòng tốt và Phật pháp. Pháp tu của Ngài chủ yếu ở truyền thống Kim Cang thừa.',
    'Tượng thân đỏ, thường bốn tay, nhảy múa hoan hỷ trên hoa sen đỏ và đĩa mặt trời, một chân đặt trên một hình nằm sấp. Ngài cầm cung tên bằng hoa, móc sắt và dây thòng lọng bằng hoa, đội mão năm đầu lâu, đeo vòng hoa, choàng lụa bay và có ba mắt.',
    'Người ta cầu cho mọi người hòa thuận, lòng xa hận thù, có của cải nâng đỡ việc tu và ước nguyện thành tựu mà cũng lợi cho người khác. Trong Mật pháp, màu đỏ và mũi tên hoa tượng trưng cho dục vọng đã chuyển hóa: tình yêu dẫn người đến từ bi chứ không đến tổn hại.',
  ],
  jambhala: [
    'Hoàng Tài Thần (Jambhala, tiếng Tạng là Dzambhala) là Bổn tôn của tài bảo trong Phật giáo. Truyền thống xem Ngài là hóa thân của Quán Thế Âm và gần gũi với Tỳ Sa Môn Thiên vương giữ phương bắc. Việc của Ngài là giúp chúng sinh thoát nghèo để yên tâm tu học Phật pháp.',
    'Tượng thân vàng, bụng tròn, gương mặt hiền hòa vui vẻ, ngồi trên tòa sen. Tay phải cầm quả chanh hoặc ngọc như ý, tay trái ôm con chồn mongoose nhả châu báu; Ngài đội mão báu và dưới tòa chất đầy bảo vật.',
    'Người ta cầu vượt khó khăn và có cuộc sống chính đáng, đủ đầy; nhiều người nhân danh Ngài mà bố thí cho người nghèo. Chú của Ngài là “Om jambhala jalendraye svaha”. Điều Ngài dạy: của cải tốt nhất là dùng để cho, và kho báu thật là tấm lòng rộng rãi.',
  ],
  sanmendaikoku: [
    'Tam Diện Đại Hắc Thiên là tôn tượng của Phật giáo Nhật Bản hợp ba vị hộ pháp làm một: Đại Hắc Thiên, Tỳ Sa Môn Thiên và Biện Tài Thiên. Đại Hắc Thiên bắt nguồn từ Mahākāla (“Đại Hắc”), vị hộ pháp Ấn Độ, ở Nhật thành vị thần phúc đức và giữ bếp chùa, nhất là trong Thiên Thai tông.',
    'Tượng một đầu ba mặt, mỗi mặt một vẻ, nhiều tay cầm ngọc như ý cùng cây búa nhỏ và túi của Đại Hắc Thiên. Ngài thường ngồi trên bao gạo, vừa uy nghiêm vừa từ ái để che chở chúng sinh.',
    'Người ta cầu làm ăn và sinh kế thuận lợi, nhà cửa bình an, tránh xa nguy hiểm. Dâng cơm là tục xưa. Dưới ánh sáng Phật pháp, Ngài nhắc rằng sung túc đến từ sự chu đáo, lao động ngay thẳng và lòng biết ơn bữa cơm trên bàn.',
  ],
  vaisravana: [
    'Tỳ Sa Môn Thiên (Đa Văn Thiên Vương), nghĩa là “vị nghe nhiều”, là một trong Tứ Đại Thiên Vương giữ bốn phương, trấn phía bắc. Ngài là vị hộ pháp của Phật pháp và hành giả; ở Nhật là một trong Thất Phúc Thần.',
    'Tượng là vị võ tướng oai phong mặc giáp, đứng vững với vẻ nghiêm nghị, quanh thân có lửa. Tay phải cầm thương hay kích, tay trái nâng tháp báu nhỏ chứa châu báu, biểu thị việc gìn giữ Phật pháp. Ở Tây Tạng Ngài là vua của tài bảo, cưỡi sư tử.',
    'Người ta cầu tránh kẻ thù và tai họa, đi đường bình an, và sự sung túc có được chính đáng bền lâu. Cũng có người cầu Phật pháp được gìn giữ trong thời khó. Chú của Ngài là “Om vaishravanaya svaha”; ở Nhật, chùa Kurama-dera thờ Ngài rất trọng.',
  ],
  padmasambhava: [
    'Liên Hoa Sinh Đại Sĩ (Padmasambhava), nghĩa là “vị sinh từ hoa sen”, ở Tây Tạng gọi là Guru Rinpoche, “bậc thầy quý báu”. Thế kỷ VIII, theo lời mời của nhà vua, Ngài từ Ấn Độ sang Tây Tạng giúp Phật giáo thiết lập. Ngài được tôn là cội nguồn của phái Nyingma, truyền rằng Ngài đã chôn giấu giáo pháp để đời sau tìm ra.',
    'Tượng đội mũ đỏ hình hoa sen (đỉnh có chày kim cang và lông kền kền), ánh mắt sắc sảo, mặc áo gấm lộng lẫy; tay phải cầm chày kim cang, tay trái cầm chén sọ chứa nước cam lồ trường thọ. Khuỷu tay trái tựa cây trượng ba chĩa (khaṭvāṅga), Ngài ngồi trên đài sen.',
    'Người ta cầu được che chở trong thời loạn, trừ chướng ngại và sáng suốt khi tu tập. Hành giả trì “Chú Kim Cang Thượng Sư”: Om ah hum vajra guru padma siddhi hum. Mồng mười mỗi tháng theo lịch Tây Tạng là ngày cúng dường và cầu nguyện Ngài.',
  ],
  amitabha: [
    'A Di Đà Phật nghĩa là “Vô Lượng Quang” và “Vô Lượng Thọ”, là giáo chủ cõi Tịnh độ Cực Lạc phương Tây. Kinh kể rằng xưa Ngài là một vị vua, xuất gia thành Tỳ-kheo Pháp Tạng, phát bốn mươi tám đại nguyện, lập cõi nước để ai thành tín niệm danh hiệu Ngài đều được sinh về và đến giác ngộ. Ngài là một trong những vị Phật được tôn kính nhất ở Đông Á.',
    'Tượng ngồi trên đài sen hoặc đứng, thân vàng, tai dài, nụ cười từ ái, tay kết ấn thiền định hay thuyết pháp. Tượng tiếp dẫn có một tay giơ lên, một tay hạ xuống, như Ngài giáng xuống đón người lâm chung. Hai bên thường có Quán Thế Âm và Đại Thế Chí.',
    'Pháp môn Tịnh độ lấy việc tin tưởng niệm “Nam mô A Di Đà Phật” làm gốc. Người ta cầu tâm an đời này, an ủi nỗi buồn, và cho mình cùng người thân có nơi về tốt. Trong Mật tông, Ngài là đức Phật đỏ phương tây, biểu thị diệu quan sát trí và từ bi.',
  ],
  mahasthamaprapta: [
    'Đại Thế Chí Bồ Tát, nghĩa là “vị đạt được sức mạnh lớn”, là bậc Bồ Tát trí tuệ. Cùng Quán Thế Âm, Ngài hầu bên Phật A Di Đà, ba vị hợp thành “Tây phương Tam Thánh”. Nếu Quán Thế Âm là hiện thân của từ bi thì Đại Thế Chí là sức mạnh của trí tuệ, ánh sáng của Ngài chiếu khắp chúng sinh, giúp lìa khổ ba đường ác.',
    'Tượng đứng hoặc ngồi bên phải Phật A Di Đà, dáng thanh nhã dịu dàng. Trên mão có một bình chứa ánh sáng trí tuệ là dấu hiệu của Ngài; tay chắp hay giữ dáng cung kính, đôi khi cầm hoa sen. Tượng gần giống Quán Thế Âm, phân biệt nhờ chiếc bình.',
    'Trong Kinh Lăng Nghiêm, Ngài kể pháp tu của mình: nhiếp cả sáu căn, niệm Phật nối tiếp để vào tam muội. Ngày 13 tháng Bảy âm lịch là ngày vía Ngài. Người ta cầu trí tuệ, tâm an định và sức mạnh trên đường về Tịnh độ.',
  ],
  bhaisajyaguru: [
    'Dược Sư Phật (Dược Sư Lưu Ly Quang Như Lai) là giáo chủ cõi Tịnh Lưu Ly phương đông. Kinh Dược Sư kể rằng khi còn là Bồ Tát, Ngài phát mười hai đại nguyện trừ khổ bệnh tật, nghèo khó, sợ hãi và giúp chúng sinh đến giác ngộ. Ngài được tôn kính khắp Đông Á và Tây Tạng.',
    'Tượng ngồi trên đài sen, thân màu lưu ly xanh hoặc vàng, gương mặt an hòa; tay trái cầm bình hay bát thuốc, tay phải kết ấn ban cho. Có tượng tay phải cầm quả a-lê-lặc, một vị thuốc cổ truyền. Hai bên thường có Bồ Tát Nhật Quang và Nguyệt Quang.',
    'Người ta cầu chữa lành thân tâm, bệnh khỏi, và người mất ra đi an lành. Tụng Kinh Dược Sư hay niệm “Nam mô Dược Sư Lưu Ly Quang Như Lai” là pháp tu phổ biến; nhiều người cũng thắp đèn nhân danh Ngài vào ngày sinh nhật hay lúc bệnh.',
  ],
  vairocana: [
    'Đại Nhật Như Lai (Tỳ Lô Giá Na) nghĩa là “vị chiếu sáng khắp nơi”. Trong Hoa Nghiêm, Ngài là Pháp thân Phật, ánh sáng đầy khắp vũ trụ và mọi thế giới là thân Ngài. Trong Mật tông (như Chân Ngôn tông), Ngài là trung tôn của mạn-đà-la, mọi đức Phật đều từ Ngài mà sinh.',
    'Đại Nhật Thai Tạng giới kết Pháp giới định ấn; Đại Nhật Kim Cang giới kết Trí quyền ấn, tay phải nắm ngón trỏ dựng của tay trái. Tượng có thể đội mão và đeo anh lạc. Trong truyền thống Ngũ Phật, Ngài ngồi ở giữa, thân trắng, bốn đức Phật quanh bốn phương.',
    'Người ta kính Ngài như nguồn trí tuệ chiếu soi muôn vật bình đẳng, cầu sự hiểu biết sáng tỏ, lìa mê lầm và trừ vô minh. Hành giả Mật tông trì chú “Om a vi ra hum kham” và quán mặt trời như ánh sáng vô biên, không phân biệt của Ngài.',
  ],
  kukai: [
    "Không Hải (空海, 774–835), sau khi viên tịch được ban thụy hiệu Hoằng Pháp Đại Sư, là người khai sáng Chân Ngôn tông, dòng Mật giáo của Nhật Bản. Sinh trên đảo Shikoku, Ngài rời trường đại học của triều đình để tu hành trong núi, và năm 804 theo sứ đoàn sang nhà Đường. Tại chùa Thanh Long ở Trường An, đại sư Huệ Quả truyền trọn cho Ngài cả hai bộ đại pháp Thai Tạng giới và Kim Cang giới, ban pháp danh quán đảnh “Biến Chiếu Kim Cang”. Về Nhật, Ngài khai sơn núi Cao Dã (Kōya) và được ban chùa Đông Tự (Tō-ji) ở Kyoto; vì lấy chùa này làm đạo tràng căn bản, dòng pháp của Ngài được gọi là “Đông Mật” (東密), cũng là nguồn gốc tên điện này.",
    "Tượng Ngài thường là vị tăng ngồi, mặc pháp y và đắp ca-sa, tay phải cầm chày kim cương năm chấu trước ngực, tay trái cầm chuỗi hạt, ánh mắt an nhiên mà tỉnh thức. Ngài còn là thi nhân, học giả và là một trong “Tam Bút”, ba nhà thư pháp lớn nhất thời bấy giờ; Ngài lập trường học cho thường dân ở Kyoto và được nhớ đến vì đã chỉ huy đắp lại hồ chứa nước Mannō ở quê nhà.",
    "Năm 835, Ngài nhập định trên núi Kōya. Tín đồ tin rằng Đại Sư đến nay vẫn ngồi thiền trong Áo Chi Viện (Okunoin), chờ ngày Bồ Tát Di Lặc hạ sinh, và mỗi ngày đều dâng cơm cúng Ngài. Những người hành hương tám mươi tám ngôi chùa ở Shikoku viết “Đồng hành nhị nhân” – “hai người cùng đi” – lên nón, vì Đại Sư luôn đi bên họ. Người ta niệm “Nam mô Đại Sư Biến Chiếu Kim Cang” để cầu sự dẫn dắt, bình an trên đường đi và thành tựu trong học tập.",
  ],
  akshobhya: [
    'A Súc Phật nghĩa là “bậc bất động”, là giáo chủ cõi Diệu Hỷ (Abhirati) phương đông. Kinh A Súc Phật Quốc kể xưa Ngài là một Tỳ-kheo phát nguyện không bao giờ nổi giận hay oán hận với bất kỳ chúng sinh nào, giữ trọn nguyện cho đến khi thành Phật. Ngài được tôn kính trong Đại thừa và Mật tông, là một trong Ngũ Trí Như Lai.',
    'Tượng ngồi thiền định; ở Tây Tạng thân xanh lam, tay phải chạm đất (ấn xúc địa), lấy đất làm chứng cho sự giác ngộ, tay trái đặt trên đùi. Chày kim cang là biểu tượng, và dưới tòa có voi.',
    'A Súc Phật biểu thị Đại viên cảnh trí: tâm như gương soi muôn vật mà không bị lay động. Người ta cầu sự bình tĩnh khi đối diện giận dữ, thanh lọc nghiệp xấu và tâm vững vàng trong khó khăn. Trong tu tập Tây Tạng, Ngài cũng gắn với việc tịnh hóa nghiệp ác.',
  ],
  ksitigarbha: [
    'Địa Tạng Vương Bồ Tát, nghĩa là “kho tàng của đất”. Kinh Địa Tạng Bản Nguyện kể Ngài thề “địa ngục chưa trống, thề không thành Phật”, nên là vị Bồ Tát vào nơi khổ nhất để cứu độ. Ngài được tôn là bậc hộ trì người đã khuất, người đi xa và trẻ nhỏ.',
    'Tượng mang tướng tỳ-kheo cạo đầu, mặc áo giản dị, đôi khi đội mão Ngũ Phật. Tay phải cầm tích trượng sáu vòng, tiếng vang đánh thức chúng sinh khỏi giấc ngủ tối; tay trái nâng ngọc như ý soi sáng bóng tối. Ngài ngồi trên sen hoặc đứng. Ở Nhật, tượng Jizō đá quàng yếm đỏ thường đứng bên đường.',
    'Người ta cầu cho người thân đã mất được vãng sinh an lành, và cha mẹ mất con cầu nguyện nơi Ngài. Tụng Kinh Địa Tạng và niệm “Nam mô Địa Tạng Vương Bồ Tát” là pháp tu phổ biến, nhất là tháng Bảy âm lịch. Ngày vía 30 tháng Bảy âm lịch; nhiều người cũng cầu Ngài cho chuyến đi bình an.',
  ],
  manjushri: [
    'Văn Thù Sư Lợi Bồ Tát (Mañjuśrī), nghĩa là “diệu cát tường”, là bậc Bồ Tát về trí tuệ. Ngài xuất hiện trong nhiều kinh, như Kinh Duy Ma Cật (luận bàn với cư sĩ Duy Ma Cật) và Kinh Hoa Nghiêm. Ở Trung Hoa, núi Ngũ Đài là đạo tràng của Ngài, và Ngài là một trong bốn đại Bồ Tát.',
    'Tượng là vị hoàng tử trẻ cưỡi sư tử, biểu thị sức mạnh của trí tuệ. Tay phải cầm kiếm trí tuệ chặt đứt vô minh, tay trái cầm hoa sen đỡ Kinh Bát Nhã. Đôi khi Ngài có năm búi tóc chỉ năm trí. Cùng Phổ Hiền cưỡi voi trắng, Ngài đứng hai bên Phật Thích Ca.',
    'Học trò, học giả và ai muốn suy nghĩ sáng rõ đều cầu Ngài về trí tuệ, học hành và biện tài. Truyền thống Tây Tạng trì chú “Om a ra pa tsa na dhih”, lặp lại chữ cuối “dhih” để làm tâm sắc bén. Ngài là bậc thầy dạy ta thấy sự vật đúng như thật.',
  ],
  akashagarbha: [
    'Hư Không Tạng Bồ Tát nghĩa là “kho tàng của hư không”, trí tuệ và phước đức của Ngài rộng lớn vô biên như hư không. Ngài là một trong Bát Đại Bồ Tát, giữ vị trí đặc biệt trong Mật tông, tin rằng tu pháp của Ngài giúp tăng trí nhớ và trí tuệ.',
    'Tượng ngồi trên đài sen, đội mão Ngũ Phật hay mão báu. Tay phải cầm kiếm tượng trưng trí tuệ chặt đứt vô minh, tay trái cầm ngọc như ý tượng trưng phước đức đáp ứng mọi nhu cầu. Ở Nhật còn có tượng cầm ngọc và nụ sen.',
    'Pháp nổi tiếng nhất là “Hư Không Tạng Cầu Văn Trì Pháp” để tăng trí nhớ: tương truyền Không Hải, người sáng lập Chân Ngôn tông, đã tu pháp này khi còn trẻ và hiểu sâu giáo pháp. Người ta cầu trí tuệ, trí nhớ và phước đức dồi dào như hư không.',
  ],
  shakyamuni: [
    'Thích Ca Mâu Ni nghĩa là “bậc hiền triết dòng Thích Ca”, là đức Phật lịch sử, sinh vào khoảng thế kỷ V–VI trước Công nguyên tại Lumbini (nay thuộc Nepal), tên là Siddhārtha Gautama. Ngài rời nếp sống an nhàn nơi hoàng cung, tu khổ hạnh nhiều năm, giác ngộ dưới cội bồ-đề ở Bodh Gayā và suốt khoảng bốn mươi lăm năm thuyết Tứ Diệu Đế cùng con đường thoát khổ. Ngài là bậc thầy của mọi Phật tử.',
    'Tượng ngồi thiền định trên đài sen, y vắt một hoặc hai vai, giữa trán có tướng bạch hào và đỉnh đầu có nhục kế. Các ấn thường gặp là xúc địa ấn, lấy đất làm chứng cho giác ngộ, và thuyết pháp ấn, hai tay trước ngực. Gương mặt bình thản, hiền từ.',
    'Người ta quy y Phật, lấy Pháp làm đường đi và kính Tăng. Cầu trí tuệ, bình an và sức mạnh sống từ bi, không làm hại. Thường niệm “Nam mô Bổn Sư Thích Ca Mâu Ni Phật” hay tụng Tâm Kinh. Ngày Đản sinh, Thành đạo và Niết bàn được kỷ niệm hằng năm trong các đại lễ.',
  ],
  maitreya: [
    'Di Lặc Bồ Tát nghĩa là “bậc từ bi”, là vị Bồ Tát sẽ thành Phật kế tiếp sau khi giáo pháp của Thích Ca đã mai một trên đời. Cho đến lúc đó, Ngài đang thuyết pháp cho chư thiên ở cõi trời Đâu Suất. Gần như mọi truyền thống Phật giáo đều kính Ngài, và Ngài là biểu tượng của hy vọng ở tương lai.',
    'Tượng kiểu Ấn Độ ngồi hai chân buông xuống đất, sẵn sàng đứng dậy, đội mão, cầm bình hay bánh xe pháp. Ở Trung Hoa và Việt Nam, người ta quen hình Hòa thượng Bố Đại bụng to, cười tươi, vác túi vải, bắt nguồn từ vị sư thế kỷ X là Khế Thử, được xem là hóa thân của Di Lặc. Nụ cười lớn biểu thị thiện ý vô biên.',
    'Người ta cầu niềm vui, sự tử tế và tấm lòng rộng rãi. Nhiều người nguyện được sinh nơi Ngài khi Ngài xuất hiện để trực tiếp nghe pháp. Hành giả niệm “Nam mô Di Lặc Bồ Tát” và nhớ đến tâm từ. Thờ Ngài trong nhà nhắc ta đón nhận cuộc sống bằng nụ cười.',
  ],
  tara: [
    'Độ Mẫu (Tārā), nghĩa là “bậc đưa qua bờ”, là vị nữ Bồ Tát trong Phật giáo Tây Tạng, được tôn là mẹ của giải thoát. Truyền rằng Ngài sinh từ giọt lệ của Quán Thế Âm khi thấy khổ đau vô tận của chúng sinh. Lục Độ Mẫu là vị nổi tiếng nhất trong hai mươi mốt Độ Mẫu, biểu thị lòng bi mau lẹ và chủ động.',
    'Tượng thân xanh lục, ngồi trên đài sen và vầng trăng, chân phải duỗi ra như sẵn sàng đứng dậy cứu giúp. Tay phải đặt trên gối kết ấn ban nguyện, tay trái cầm cuống sen xanh kết ấn quy y. Ngài đội mão báu, mặc lụa là.',
    'Lời nguyện nổi tiếng nhất là bài Tán Thán Hai Mươi Mốt Độ Mẫu cùng chú “Om tare tuttare ture svaha”. Người ta cầu xa lìa sợ hãi, trừ chướng ngại và được cứu giúp mau lẹ khi gặp nguy trên đường hay trong lòng. Ngài là người mẹ từ bi luôn đáp lời người xưng gọi.',
  ],
  amoghasiddhi: [
    'Bất Không Thành Tựu Phật nghĩa là “thành tựu không hư dối”, là một trong Ngũ Trí Như Lai của Mật tông, trấn phương bắc. Ngài biểu thị Thành sở tác trí: khả năng đưa sự nghiệp giác ngộ đến viên mãn dù hoàn cảnh nào, và cũng tượng trưng sự xa lìa ganh tị, đố kỵ.',
    'Tượng ngồi thiền định, thân màu xanh lục, tay phải giơ lên kết ấn vô úy, tay trái đặt trên gối. Chày yết-ma (kim cang chữ thập) là biểu tượng, tòa do chim thần Garuda nâng đỡ. Màu xanh lục là cây cỏ đang lớn và gió, đều lặng lẽ mà hoạt động.',
    'Người ta cầu thoát sợ hãi, có can đảm kiên trì và thành công trong mục tiêu chính đáng. Trong pháp tu Ngũ Phật, Ngài là vị đối trị ganh tị, giúp lấy thành công của người làm niềm vui của mình. Chú của Ngài là “Om amoghasiddhi ah hum”.',
  ],
  whitetara: [
    'Bạch Độ Mẫu là một vị Độ Mẫu nổi tiếng với lòng từ dịu dàng, trường thọ và chữa lành, còn gọi là Độ Mẫu Như Ý Luân (Cintācakra). Truyền rằng Ngài sinh từ lòng bi của Quán Thế Âm, và ở Tây Tạng là một trong ba Bổn tôn trường thọ. Ngài được kính như người mẹ coi mọi chúng sinh như con.',
    'Tượng thân trắng như trăng, ngồi kiết già kim cang trên đài sen, gương mặt thanh tịnh và trẻ trung. Ngài có bảy mắt: ba mắt trên mặt, cộng một mắt ở mỗi lòng bàn tay và lòng bàn chân, thấy mọi khổ đau khắp nơi. Tay phải kết ấn ban nguyện, tay trái cầm hoa sen trắng.',
    'Người ta cầu sức khỏe, sống lâu, khỏi bệnh và trí tuệ. Chú của Ngài là “Om tare tuttare ture mama ayuh punya jnana pushtim kuru svaha”, cầu tăng trưởng thọ mạng, phước đức và trí tuệ. Nhiều người tu pháp này cho người bệnh và cho sự trường thọ của các bậc thầy.',
  ],
  marici: [
    'Ma Lợi Chi Thiên (Marīcī), nghĩa là “tia sáng”, “ánh nắng”, là nữ thần của ánh sáng và bình minh, đi trước mặt trời, không ai thấy hay bắt được. Ở Nhật, võ sĩ và người đi xa tôn Ngài là vị hộ trì; Phật giáo Trung Hoa và Tây Tạng cũng thờ Ngài.',
    'Tượng nhiều tay; có tượng ba mặt tám tay, cưỡi xe bảy con lợn rừng kéo hay đứng trên lợn rừng. Tay cầm kim chỉ, cung, móc, hoa sen, chày kim cang và phướn; mão có tượng Đại Nhật Như Lai. Ở Nhật cũng có Ma Lợi Chi Thiên mặc giáp như võ tướng.',
    'Người ta cầu đi đường bình an, tránh tai nạn và kẻ thù, xa lìa tai ương. Chú Ma Lợi Chi (“Om marici svaha”) được trì tụng rộng rãi. Vì Ngài không ai thấy được, cũng có thể hiểu là bài học “không bị chú ý, không bị hại”: tâm lặng và sáng, không để lại dấu vết cho tai họa bám vào.',
  ],
  ratnasambhava: [
    'Bảo Sinh Như Lai nghĩa là “vị sinh từ châu báu”, là một trong Ngũ Trí Như Lai của Mật tông, trấn phương nam. Ngài biểu thị Bình đẳng tính trí: thấy mọi chúng sinh, cao hay thấp, đều bình đẳng về giá trị. Đức của Ngài là bố thí, đối trị ngã mạn và tham lam.',
    'Tượng ngồi thiền định, thân vàng, tay phải duỗi xuống kết ấn ban cho, bố thí khắp mọi loài, tay trái đặt trên gối. Ngọc như ý là biểu tượng, và tòa do ngựa nâng. Màu vàng biểu thị sự dồi dào của mặt trời giữa trưa.',
    'Người ta cầu tâm rộng rãi, thoát nghèo và cảm nhận sự giàu có bên trong. Trong tu tập, Ngài chuyển ngã mạn thành hiểu biết rằng ai cũng có cùng bản tính. Chú của Ngài là “Om ratnasambhava tram”, và trong mạn-đà-la Ngài là Phật phương nam.',
  ],
  acala: [
    'Bất Động Minh Vương (Acala) nghĩa là “bậc bất động”, đứng đầu các Minh Vương của Mật tông, là thân phẫn nộ của Đại Nhật Như Lai và là sứ giả thực hiện lòng từ bi của Ngài. Ở Nhật, Ngài là một trong các vị hộ pháp được yêu mến nhất, được thờ trong Chân Ngôn tông, Thiên Thai tông và truyền thống tu núi.',
    'Tượng ngồi hoặc đứng trên tảng đá, thân xanh đen, mắt giận trợn tròn, miệng lộ nanh, một bím tóc buông trên vai. Tay phải cầm kiếm chặt đứt vô minh, tay trái cầm dây trói các sức phá hoại; sau lưng là hào quang lửa thiêu hết mọi chướng ngại.',
    'Sau gương mặt dữ là lòng bi sâu: như cha mẹ nghiêm khắc để bảo vệ con, Ngài xua đuổi chướng ngại, tổn hại và mê lầm trong tâm. Người ta cầu được che chở, trừ chướng ngại và ý chí vững vàng. Chú của Ngài là “Namah samanta vajranam ham”; ở Nhật có lễ hộ ma (goma) lấy Ngài làm bổn tôn.',
  ],
  vajrapani: [
    'Kim Cang Thủ Bồ Tát (Vajrapāṇi) nghĩa là “bậc cầm chày kim cang trong tay”, là một trong những vị Bồ Tát cổ xưa nhất: trong các kinh sơ kỳ, Ngài theo hầu và hộ vệ Đức Phật. Cùng với Quán Âm và Văn Thù, Ngài là một trong ba vị Tam Tộc Tôn: Quán Âm tiêu biểu cho từ bi, Văn Thù cho trí tuệ, còn Kim Cang Thủ cho sức mạnh của chư Phật. Trong Mật giáo Đông Á, Ngài gắn liền với Kim Cang Tát Đỏa, và các vị hộ pháp canh cổng chùa (Nhân Vương ở Nhật) cũng được xem là hóa thân của Ngài.',
    'Ở Tây Tạng, Ngài thường hiện tướng phẫn nộ: thân xanh đậm, đứng trong tư thế dũng sĩ giữa lửa, tay phải giơ cao chày kim cang, tay trái bắt ấn cảnh cáo hoặc cầm dây thòng lọng, đội mão năm đầu lâu, khoác da hổ và đeo rắn làm trang sức. Khi hiện tướng hiền hòa, Ngài là vị Bồ Tát đội mão báu, trang nghiêm chuỗi ngọc, cầm chày kim cang dựng trên hoa sen.',
    'Cơn phẫn nộ của Ngài chỉ nhắm vào những gì gây hại: Ngài cắt đứt chướng ngại và sợ hãi, che chở người tu và chính giáo pháp. Tín đồ cầu nguyện Ngài để được che chở khỏi tai hại, để có sức mạnh và lòng can đảm, và để vững tâm giữ gìn giới nguyện. Thần chú của Ngài là “Oṃ vajrapāṇi hūṃ”.',
  ],
  kalachakra: [
    'Thời Luân Kim Cang (Kālacakra) nghĩa là “bánh xe thời gian”, là bổn tôn của Vô thượng Du-già Tantra trong Phật giáo Tây Tạng. Tương truyền giáo pháp này do Đức Phật thuyết, được gìn giữ ở vương quốc ẩn mật Shambhala, gom sự vận hành của thế giới bên ngoài, hơi thở trong thân và con đường giác ngộ vào một giáo lý về thời gian và các chu kỳ. Các đời Đạt-lai Lạt-ma nhiều lần truyền lễ quán đảnh Thời Luân cho đông đảo tín chúng, cầu nguyện hòa bình thế giới.',
    'Ngài đứng trong tư thế bước tới, thân màu xanh lam, có bốn mặt mỗi mặt một màu và hai mươi bốn tay cầm chày kim cang, kiếm, đinh ba, cung tên cùng nhiều pháp khí khác. Ngài ôm minh phi Viśvamātā màu vàng ròng, cả hai đứng trên hoa sen, chân đạp hai hình đỏ và trắng tượng trưng cho tham dục và sân hận. Mạn-đà-la của Ngài là một cung điện nhiều tầng cho hàng trăm vị bổn tôn, được vẽ thành tranh, hoặc rải từng hạt cát màu rồi quét đi khi hoàn tất.',
    'Sự hợp nhất của bổn tôn và minh phi biểu thị phương tiện và trí tuệ, từ bi và tánh không là một. Hành giả cầu nguyện Ngài để được trường thọ, để thời gian bên ngoài và thời gian trong thân được hài hòa, và để có trí tuệ không còn bị thời gian trói buộc. Tâm chú thường được ghi là “Oṃ haṃ kṣa ma la va ra yaṃ svāhā”; bảy chữ trong đó cùng mặt trăng, mặt trời và ngọn lửa hợp thành biểu tượng gọi là “Thập Tướng Tự Tại”, treo hai bên cửa chính điện này.',
  ],
};
export default vi;
