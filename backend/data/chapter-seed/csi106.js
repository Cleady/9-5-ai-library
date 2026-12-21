/**
 * backend/data/chapter-seed/csi106.js
 * Seed data for CSI106 – Introduction to Computer Science (Chapter-based Learning, Phase 5).
 *
 * ⚠️ ILLUSTRATIVE DATA (dữ liệu minh họa):
 *  - The chapter list mirrors the CSI106 practice quizzes (quiz 400–412). "Chương 3.1" and
 *    "Chương 3.2" both belong to chapter 3.
 *  - Chapter 2 (Numbering Systems) carries demo content written by the club to show the CSI modules:
 *    Visual Learning, Quick Reference and the step-by-step Number Converter.
 *  - Everything is seeded as `draft`. The Academic team must confirm syllabus and wording first.
 */

const r = String.raw;

const SOURCE_CLUB = { source_type: 'club', author_or_channel: '9.5 AI CLUB (demo)', license_note: 'CLB tự biên soạn – nội dung minh họa, chờ Ban Học thuật duyệt' };

const profile = {
  overview_md: `**Introduction to Computer Science (CSI106)** – Nhập môn Khoa học máy tính.

Môn học cho cái nhìn tổng quan về máy tính: cách dữ liệu được biểu diễn và lưu trữ, tổ chức phần cứng, mạng và Internet, hệ điều hành, thuật toán, ngôn ngữ lập trình, công nghệ phần mềm, cấu trúc dữ liệu, cơ sở dữ liệu và an toàn thông tin. Mỗi chương có lý thuyết ngắn, hình minh họa từng bước, bảng tra cứu nhanh, từ vựng tiếng Anh và bài luyện tập.

> Nội dung đang ở giai đoạn thử nghiệm. Đề cương và thứ tự chương chính thức do Ban Học thuật xác nhận.`,
  objectives: [
    'Biểu diễn số trong các hệ cơ số 2, 8, 10, 16 và đổi qua lại giữa chúng.',
    'Giải thích cách máy tính lưu trữ số nguyên, số thực, văn bản, hình ảnh và âm thanh.',
    'Mô tả các thành phần chính của máy tính, hệ điều hành và mạng máy tính.',
    'Đọc và viết thuật toán đơn giản bằng mã giả, nhận biết các cấu trúc dữ liệu cơ bản.',
    'Đọc hiểu thuật ngữ tiếng Anh chuyên ngành trong đề thi.'
  ],
  prerequisites: [
    'Toán THPT: lũy thừa, phép chia lấy dư.',
    'Biết sử dụng máy tính cơ bản.',
    'Từ vựng tiếng Anh cơ bản về máy tính: data, memory, file, network.'
  ]
};

const chapters = [
  { order: 1, title_en: 'Computer Organization', title_vi: 'Tổ chức máy tính' },
  {
    order: 2,
    title_en: 'Numbering Systems',
    title_vi: 'Hệ thống số',
    summary: 'Hệ đếm theo vị trí; đổi giữa hệ 2, 8, 10, 16 bằng khai triển theo vị trí, chia liên tiếp và nhóm bit.',
    objectives: [
      'Giải thích hệ đếm theo vị trí: cơ số, chữ số và trọng số.',
      'Đổi một số từ hệ 2, 8, 16 sang hệ 10 bằng khai triển theo vị trí.',
      'Đổi số nguyên hệ 10 sang hệ 2, 8, 16 bằng phép chia liên tiếp.',
      'Đổi nhanh giữa hệ 2 và hệ 8 / 16 bằng cách nhóm 3 hoặc 4 bit.'
    ],
    // CSI chapter 2 is where the step-by-step converter belongs
    modules: { converter: true }
  },
  { order: 3, title_en: 'Data Storage & Operations on Data', title_vi: 'Lưu trữ dữ liệu & Các phép toán trên dữ liệu' },
  { order: 4, title_en: 'Computer Networks and Internet', title_vi: 'Mạng máy tính và Internet' },
  { order: 5, title_en: 'Operating Systems', title_vi: 'Hệ điều hành' },
  { order: 6, title_en: 'Algorithms', title_vi: 'Thuật toán' },
  { order: 7, title_en: 'Programming Languages', title_vi: 'Ngôn ngữ lập trình' },
  { order: 8, title_en: 'Software Engineering', title_vi: 'Công nghệ phần mềm' },
  { order: 9, title_en: 'Data Structures', title_vi: 'Cấu trúc dữ liệu' },
  { order: 10, title_en: 'File Structures', title_vi: 'Cấu trúc tệp' },
  { order: 11, title_en: 'Databases', title_vi: 'Cơ sở dữ liệu' },
  { order: 12, title_en: 'Security and Ethical Issues', title_vi: 'Bảo mật và Đạo đức' }
];

// Demo content for chapter 2 ------------------------------------------------------------
const demoChapterOrder = 2;

const topics = [
  { slug: 'positional', title_en: 'Positional Number Systems', title_vi: 'Hệ đếm theo vị trí' },
  { slug: 'to-decimal', title_en: 'Converting to Decimal', title_vi: 'Đổi sang hệ 10' },
  { slug: 'from-decimal', title_en: 'Converting from Decimal', title_vi: 'Đổi từ hệ 10' },
  { slug: 'grouping', title_en: 'Binary ↔ Octal / Hexadecimal', title_vi: 'Nhị phân ↔ Bát phân / Thập lục phân' }
];

const theory = [
  {
    topic: 'positional',
    payload: {
      heading: 'Positional systems – Hệ đếm theo vị trí',
      kind: 'definition',
      body_md: r`Trong **hệ đếm theo vị trí** (*positional number system*) với **cơ số** \(b\) (*base*), mỗi chữ số có một **trọng số** (*weight*) phụ thuộc vào vị trí của nó:

\[ (d_{k-1} \dots d_1 d_0)_b = d_{k-1} \cdot b^{k-1} + \dots + d_1 \cdot b^1 + d_0 \cdot b^0 \]

| System | Base | Digits |
| --- | --- | --- |
| Binary · nhị phân | 2 | 0, 1 |
| Octal · bát phân | 8 | 0 – 7 |
| Decimal · thập phân | 10 | 0 – 9 |
| Hexadecimal · thập lục phân | 16 | 0 – 9, A – F |`
    }
  },
  {
    topic: 'positional',
    payload: {
      heading: 'Why computers use binary',
      kind: 'note',
      body_md: 'Mạch điện tử chỉ cần phân biệt hai trạng thái (có điện / không có điện), nên hệ 2 là tự nhiên nhất cho phần cứng. Hệ 8 và hệ 16 chỉ là **cách viết gọn** của dãy bit: 1 chữ số hex = 4 bit, 1 chữ số octal = 3 bit.'
    }
  },
  {
    topic: 'to-decimal',
    payload: {
      heading: 'Any base → decimal',
      kind: 'text',
      body_md: r`Nhân mỗi chữ số với trọng số của nó rồi cộng lại.

Ví dụ: \((2A)_{16} = 2 \cdot 16^1 + 10 \cdot 16^0 = 32 + 10 = 42\).`
    }
  },
  {
    topic: 'from-decimal',
    payload: {
      heading: 'Decimal → any base: repeated division',
      kind: 'theorem',
      body_md: r`Chia liên tiếp số nguyên cho cơ số \(b\), ghi lại **số dư** ở mỗi bước, dừng khi thương bằng 0. Đọc các số dư **từ dưới lên** (số dư cuối cùng là chữ số có trọng số lớn nhất).`
    }
  },
  {
    topic: 'grouping',
    payload: {
      heading: 'Shortcut: grouping bits',
      kind: 'text',
      body_md: 'Vì \\(8 = 2^3\\) và \\(16 = 2^4\\): nhóm các bit **từ phải sang trái** thành nhóm 3 bit (octal) hoặc 4 bit (hex), thêm 0 vào bên trái nếu nhóm cuối thiếu, rồi đổi từng nhóm.'
    }
  }
];

const visuals = [
  {
    title: 'Place values of a byte',
    topic_slug: 'to-decimal',
    image_url: '/assets/images/chapter-learning/csi106-place-values.svg',
    alt: 'Tám ô bit với trọng số 128, 64, 32, 16, 8, 4, 2, 1; bit 10011100 cộng lại bằng 156',
    body_md: 'Mỗi ô là một bit. Ô màu xanh là bit 1: cộng trọng số của các ô đó để được giá trị thập phân.'
  },
  {
    title: '156 → binary by repeated division',
    topic_slug: 'from-decimal',
    body_md: 'Bấm **Next step** để xem từng phép chia. Số dư (màu đậm) được đọc từ dưới lên.',
    steps: [
      '**156 ÷ 2 = 78**, dư **0** → bit thấp nhất \\(d_0 = 0\\)',
      '**78 ÷ 2 = 39**, dư **0** → \\(d_1 = 0\\)',
      '**39 ÷ 2 = 19**, dư **1** → \\(d_2 = 1\\)',
      '**19 ÷ 2 = 9**, dư **1** → \\(d_3 = 1\\)',
      '**9 ÷ 2 = 4**, dư **1** → \\(d_4 = 1\\)',
      '**4 ÷ 2 = 2**, dư **0** → \\(d_5 = 0\\)\n\n**2 ÷ 2 = 1**, dư **0** → \\(d_6 = 0\\)',
      '**1 ÷ 2 = 0**, dư **1** → \\(d_7 = 1\\). Thương bằng 0 nên dừng.',
      'Đọc số dư từ dưới lên: **\\(156_{10} = 10011100_2\\)**. Kiểm tra lại: 128 + 16 + 8 + 4 = 156 ✓'
    ]
  },
  {
    title: 'Binary → hexadecimal by grouping',
    topic_slug: 'grouping',
    steps: [
      'Bắt đầu với \\(1011010111_2\\) (10 bit).',
      'Nhóm 4 bit **từ phải sang trái**: `10 | 1101 | 0111`.',
      'Nhóm bên trái thiếu bit → thêm 0: `0010 | 1101 | 0111`.',
      'Đổi từng nhóm: `0010` = 2, `1101` = 13 = **D**, `0111` = 7.',
      'Kết quả: **\\(1011010111_2 = 2D7_{16}\\)**'
    ]
  }
];

const references = [
  {
    group: 'Tables',
    title: 'Powers of 2',
    body_md: `| n | 2ⁿ | n | 2ⁿ |
| --- | --- | --- | --- |
| 0 | 1 | 8 | 256 |
| 1 | 2 | 9 | 512 |
| 2 | 4 | 10 | 1024 |
| 3 | 8 | 11 | 2048 |
| 4 | 16 | 12 | 4096 |
| 5 | 32 | 13 | 8192 |
| 6 | 64 | 14 | 16384 |
| 7 | 128 | 15 | 32768 |`
  },
  {
    group: 'Tables',
    title: 'Decimal · Binary · Octal · Hex (0–15)',
    body_md: `| Dec | Bin | Oct | Hex |
| --- | --- | --- | --- |
| 0 | 0000 | 0 | 0 |
| 1 | 0001 | 1 | 1 |
| 2 | 0010 | 2 | 2 |
| 3 | 0011 | 3 | 3 |
| 4 | 0100 | 4 | 4 |
| 5 | 0101 | 5 | 5 |
| 6 | 0110 | 6 | 6 |
| 7 | 0111 | 7 | 7 |
| 8 | 1000 | 10 | 8 |
| 9 | 1001 | 11 | 9 |
| 10 | 1010 | 12 | A |
| 11 | 1011 | 13 | B |
| 12 | 1100 | 14 | C |
| 13 | 1101 | 15 | D |
| 14 | 1110 | 16 | E |
| 15 | 1111 | 17 | F |`
  },
  {
    group: 'Methods',
    title: 'Which method for which conversion?',
    body_md: `| From → To | Method |
| --- | --- |
| 2, 8, 16 → 10 | Khai triển theo vị trí, cộng trọng số |
| 10 → 2, 8, 16 | Chia liên tiếp, đọc số dư từ dưới lên |
| 2 → 8 / 16 | Nhóm 3 / 4 bit từ phải sang trái |
| 8 / 16 → 2 | Thay mỗi chữ số bằng 3 / 4 bit |
| 8 ↔ 16 | Đi qua hệ 2 |`
  }
];

const vocabulary = [
  { term_en: 'base (radix)', meaning_vi: 'cơ số', explanation: 'Số ký hiệu khác nhau mà hệ đếm sử dụng.', example: 'The hexadecimal system has base 16.' },
  { term_en: 'bit', meaning_vi: 'bit (chữ số nhị phân)', explanation: 'Đơn vị nhỏ nhất của dữ liệu, nhận giá trị 0 hoặc 1.', example: 'A byte consists of 8 bits.' },
  { term_en: 'place value (weight)', meaning_vi: 'trọng số của vị trí', explanation: 'Giá trị của một vị trí, bằng cơ số mũ chỉ số vị trí.', example: 'In binary, the place value of the 4th bit from the right is 2³ = 8.' },
  { term_en: 'most significant bit (MSB)', meaning_vi: 'bit có trọng số lớn nhất', explanation: 'Bit ngoài cùng bên trái.', example: 'In two’s complement, the MSB shows the sign.' },
  { term_en: 'least significant bit (LSB)', meaning_vi: 'bit có trọng số nhỏ nhất', explanation: 'Bit ngoài cùng bên phải.', example: 'An even binary number has LSB = 0.' },
  { term_en: 'remainder', meaning_vi: 'số dư', explanation: 'Phần còn lại sau phép chia nguyên.', example: 'Read the remainders from bottom to top.' }
];

const mistakes = [
  {
    category: 'reading',
    title: 'Reading the remainders in the wrong order',
    wrong: 'Đổi 6 sang nhị phân: 6÷2 dư 0, 3÷2 dư 1, 1÷2 dư 1, rồi viết **011**.',
    right: 'Đọc số dư **từ dưới lên**: \\(6_{10} = 110_2\\).',
    why: 'Số dư đầu tiên là bit có trọng số nhỏ nhất (LSB), nên nó đứng cuối cùng.',
    avoid: 'Sau khi đổi, cộng lại trọng số để kiểm tra: 4 + 2 = 6 ✓'
  },
  {
    category: 'calculation',
    title: 'Grouping bits from the left',
    wrong: 'Đổi \\(11010_2\\) sang hex bằng cách nhóm từ trái: `1101 | 0` → D0.',
    right: 'Nhóm **từ phải sang trái** và thêm 0 bên trái: `0001 | 1010` → **1A**.',
    why: 'Nhóm từ trái làm lệch trọng số của mọi bit.',
    avoid: 'Luôn bắt đầu nhóm từ bit LSB (bên phải).'
  },
  {
    category: 'concept',
    title: 'Using the digit “8” in octal',
    wrong: 'Viết \\(128_8\\) là một số bát phân hợp lệ.',
    right: 'Hệ 8 chỉ có chữ số 0–7; \\(128_8\\) không tồn tại.',
    why: 'Mỗi chữ số phải nhỏ hơn cơ số.',
    avoid: 'Kiểm tra từng chữ số < cơ số trước khi đổi.'
  }
];

const questions = [
  {
    question: 'What is the decimal value of \\(101101_2\\)?',
    options: ['43', '45', '47', '53'],
    correct_index: 1,
    explanation: '32 + 8 + 4 + 1 = 45.',
    difficulty: 'easy',
    topic_slug: 'to-decimal'
  },
  {
    question: 'Convert \\(200_{10}\\) to hexadecimal.',
    options: ['C8', 'B8', '8C', 'D0'],
    correct_index: 0,
    explanation: '200 ÷ 16 = 12 dư 8 → C8.',
    difficulty: 'medium',
    topic_slug: 'from-decimal'
  },
  {
    question: 'Which binary number equals \\(3F_{16}\\)?',
    options: ['00111111', '11110011', '00110101', '01111111'],
    correct_index: 0,
    explanation: '3 = 0011, F = 1111.',
    difficulty: 'easy',
    topic_slug: 'grouping'
  },
  {
    question: 'How many different values can be represented with 6 bits?',
    options: ['6', '32', '63', '64'],
    correct_index: 3,
    explanation: '\\(2^6 = 64\\) giá trị (0 đến 63).',
    difficulty: 'medium',
    topic_slug: 'positional'
  },
  {
    question: 'What is \\(745_8\\) in binary?',
    options: ['111100101', '111010101', '101100111', '111100110'],
    correct_index: 0,
    explanation: '7 = 111, 4 = 100, 5 = 101.',
    difficulty: 'medium',
    topic_slug: 'grouping'
  }
];

module.exports = {
  subjectCode: 'CSI106',
  preset: 'csi',
  source: SOURCE_CLUB,
  profile,
  chapters,
  demo: { chapterOrder: demoChapterOrder, topics, theory, visuals, references, vocabulary, mistakes, questions }
};
