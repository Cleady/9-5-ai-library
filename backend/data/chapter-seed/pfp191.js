/**
 * backend/data/chapter-seed/pfp191.js
 * Seed data for PFP191 – Programming Fundamentals with Python (Chapter-based Learning, Phase 5).
 *
 * ⚠️ ILLUSTRATIVE DATA (dữ liệu minh họa):
 *  - The chapter list mirrors the PFP191 practice quizzes (quiz 201–205).
 *  - Chapter 2 (Control Flow & Loops) carries demo content written by the club to show the PFP modules:
 *    Syntax Reference, Code Examples, Debugging, Predict Output and Coding Challenges.
 *  - Everything is seeded as `draft`. The Academic team must check every code sample before publishing.
 *  - Code Playground (running code in the browser) is out of scope: it needs a separate sandbox.
 */

const SOURCE_CLUB = { source_type: 'club', author_or_channel: '9.5 AI CLUB (demo)', license_note: 'CLB tự biên soạn – nội dung minh họa, chờ Ban Học thuật duyệt' };

const profile = {
  overview_md: `**Programming Fundamentals with Python (PFP191)** – Cơ sở lập trình với Python.

Môn học dạy tư duy lập trình qua Python: biến và kiểu dữ liệu, rẽ nhánh và vòng lặp, hàm, cấu trúc dữ liệu (list, tuple, dict, set), xử lý chuỗi và tệp. Mỗi chương có bảng cú pháp, ví dụ code có giải thích, bài tìm lỗi, bài đoán kết quả và thử thách lập trình có test case.

> Nội dung đang ở giai đoạn thử nghiệm. Đề cương và thứ tự chương chính thức do Ban Học thuật xác nhận.`,
  objectives: [
    'Viết chương trình Python dùng biến, biểu thức, nhập/xuất dữ liệu.',
    'Dùng if/elif/else, vòng lặp for/while, break/continue đúng chỗ.',
    'Tách chương trình thành hàm, truyền tham số và trả về giá trị.',
    'Xử lý dữ liệu với list, tuple, dict, set, chuỗi và tệp.',
    'Đọc thông báo lỗi, tìm và sửa lỗi cú pháp, lỗi khi chạy và lỗi logic.'
  ],
  prerequisites: [
    'Toán THPT cơ bản.',
    'Đã cài Python 3 và một editor (VS Code hoặc Thonny).',
    'Từ vựng tiếng Anh cơ bản: variable, loop, function, error.'
  ]
};

const chapters = [
  { order: 1, title_en: 'Python Basics & Syntax', title_vi: 'Cơ bản & Cú pháp Python' },
  {
    order: 2,
    title_en: 'Control Flow & Loops',
    title_vi: 'Rẽ nhánh & Vòng lặp',
    summary: 'Câu lệnh if/elif/else, vòng lặp for với range(), vòng lặp while, break và continue.',
    objectives: [
      'Viết điều kiện với if/elif/else và toán tử so sánh, logic.',
      'Dùng for với range() để lặp đúng số lần, hiểu cận trên không được tính.',
      'Dùng while khi chưa biết trước số lần lặp, tránh vòng lặp vô hạn.',
      'Lần theo (trace) giá trị biến qua từng vòng lặp để đoán kết quả.'
    ]
  },
  { order: 3, title_en: 'Functions & Modules', title_vi: 'Hàm & Module' },
  { order: 4, title_en: 'Data Structures & Collections', title_vi: 'Cấu trúc dữ liệu & Collections' },
  { order: 5, title_en: 'Strings, Files & Advanced Python', title_vi: 'Chuỗi, Tệp & Python nâng cao' }
];

// Demo content for chapter 2 ------------------------------------------------------------
const demoChapterOrder = 2;

const topics = [
  { slug: 'if-else', title_en: 'Conditional Statements', title_vi: 'Câu lệnh điều kiện' },
  { slug: 'for-range', title_en: 'for Loops and range()', title_vi: 'Vòng lặp for và range()' },
  { slug: 'while', title_en: 'while Loops', title_vi: 'Vòng lặp while' },
  { slug: 'break-continue', title_en: 'break and continue', title_vi: 'break và continue' }
];

const theory = [
  {
    topic: 'if-else',
    payload: {
      heading: 'Conditional statements – Câu lệnh điều kiện',
      kind: 'definition',
      body_md: `Câu lệnh \`if\` chạy một khối lệnh khi điều kiện là \`True\`. Python xét các nhánh **từ trên xuống** và chỉ chạy **nhánh đầu tiên** có điều kiện đúng.

\`\`\`python
if score >= 8:
    grade = "A"
elif score >= 6.5:
    grade = "B"
else:
    grade = "C"
\`\`\`

Khối lệnh được xác định bằng **thụt lề** (thường 4 dấu cách), không dùng dấu ngoặc nhọn.`
    }
  },
  {
    topic: 'for-range',
    payload: {
      heading: 'for loops and range()',
      kind: 'text',
      body_md: `\`range(start, stop, step)\` sinh dãy số từ \`start\` đến **trước** \`stop\`.

| Call | Values |
| --- | --- |
| \`range(5)\` | 0, 1, 2, 3, 4 |
| \`range(2, 6)\` | 2, 3, 4, 5 |
| \`range(10, 0, -3)\` | 10, 7, 4, 1 |`
    }
  },
  {
    topic: 'while',
    payload: {
      heading: 'while loops',
      kind: 'note',
      body_md: 'Vòng lặp `while` chạy **chừng nào** điều kiện còn đúng. Bên trong vòng lặp phải có lệnh làm điều kiện dần trở thành sai, nếu không chương trình sẽ lặp vô hạn.'
    }
  },
  {
    topic: 'break-continue',
    payload: {
      heading: 'break and continue',
      kind: 'text',
      body_md: '`break` thoát hẳn khỏi vòng lặp gần nhất. `continue` bỏ qua phần còn lại của lần lặp hiện tại và chuyển sang lần lặp kế tiếp.'
    }
  }
];

const syntax = [
  {
    group: 'Conditions',
    title: 'if / elif / else',
    code: 'if condition:\n    ...\nelif other_condition:\n    ...\nelse:\n    ...',
    explanation_md: 'Chỉ nhánh đầu tiên có điều kiện đúng được chạy. `elif` và `else` là tùy chọn.',
    notes: 'Nhớ dấu hai chấm `:` cuối mỗi dòng điều kiện.'
  },
  {
    group: 'Conditions',
    title: 'Conditional expression',
    code: 'label = "even" if n % 2 == 0 else "odd"',
    explanation_md: 'Viết gọn một if/else trả về giá trị trên một dòng.'
  },
  {
    group: 'Loops',
    title: 'for with range()',
    code: 'for i in range(1, 6):\n    print(i)   # 1 2 3 4 5',
    explanation_md: '`range(1, 6)` dừng **trước** 6.',
    notes: 'Muốn lặp đến n thì viết range(1, n + 1).'
  },
  {
    group: 'Loops',
    title: 'Loop over a list with index',
    code: 'for i, name in enumerate(["An", "Binh"]):\n    print(i, name)',
    explanation_md: '`enumerate` trả về cặp (chỉ số, phần tử).'
  },
  {
    group: 'Loops',
    title: 'while loop',
    code: 'n = 10\nwhile n > 0:\n    n -= 3\nprint(n)   # -2',
    explanation_md: 'Điều kiện được kiểm tra **trước** mỗi lần lặp.'
  },
  {
    group: 'Loop control',
    title: 'break / continue',
    code: 'for x in range(10):\n    if x == 5:\n        break      # stop the loop\n    if x % 2 == 0:\n        continue   # skip even numbers\n    print(x)       # 1 3',
    explanation_md: '`break` thoát vòng lặp, `continue` sang lần lặp tiếp theo.'
  }
];

const codeExamples = [
  {
    title: 'Classify a score',
    level: 'basic',
    topic_slug: 'if-else',
    problem_md: 'Nhập điểm (0–10) và in xếp loại: **A** nếu ≥ 8, **B** nếu ≥ 6.5, **C** nếu ≥ 5, còn lại **F**.',
    code: 'score = float(input("Score: "))\n\nif score >= 8:\n    print("A")\nelif score >= 6.5:\n    print("B")\nelif score >= 5:\n    print("C")\nelse:\n    print("F")',
    output: 'Score: 7\nB',
    explanation_md: 'Với 7: điều kiện `score >= 8` sai, `score >= 6.5` đúng nên in **B** và **bỏ qua** các nhánh còn lại. Thứ tự các nhánh quan trọng: nếu viết `>= 5` trước thì 9 điểm cũng bị xếp C.'
  },
  {
    title: 'Sum of even numbers from 1 to n',
    level: 'medium',
    topic_slug: 'for-range',
    problem_md: 'Tính tổng các số chẵn từ 1 đến `n` (n = 10).',
    code: 'n = 10\ntotal = 0\nfor i in range(2, n + 1, 2):\n    total += i\nprint("Sum:", total)',
    output: 'Sum: 30',
    explanation_md: '`range(2, n + 1, 2)` sinh 2, 4, 6, 8, 10. Dùng `n + 1` để 10 được tính. Tổng = 30.'
  },
  {
    title: 'Count digits with while',
    level: 'medium',
    topic_slug: 'while',
    problem_md: 'Đếm số chữ số của một số nguyên dương mà không đổi sang chuỗi.',
    code: 'n = 90517\ncount = 0\nwhile n > 0:\n    n //= 10\n    count += 1\nprint(count)',
    output: '5',
    explanation_md: 'Mỗi lần `n //= 10` bỏ đi chữ số cuối. Vòng lặp dừng khi n = 0, lúc đó `count` là số chữ số.'
  }
];

const debugging = [
  {
    title: 'Missing colon after if',
    category: 'syntax',
    topic_slug: 'if-else',
    buggy_code: 'x = 5\nif x > 3\n    print("big")',
    error_message: '  File "main.py", line 2\n    if x > 3\n            ^\nSyntaxError: expected \':\'',
    fixed_code: 'x = 5\nif x > 3:\n    print("big")',
    explanation_md: 'Mọi dòng mở đầu khối lệnh (`if`, `elif`, `else`, `for`, `while`, `def`) phải kết thúc bằng dấu `:`.'
  },
  {
    title: 'Comparing a string with a number',
    category: 'runtime',
    topic_slug: 'if-else',
    buggy_code: 'age = input("Age: ")\nif age >= 18:\n    print("Adult")',
    error_message: "TypeError: '>=' not supported between instances of 'str' and 'int'",
    fixed_code: 'age = int(input("Age: "))\nif age >= 18:\n    print("Adult")',
    explanation_md: '`input()` luôn trả về **chuỗi**. Phải đổi sang số bằng `int()` hoặc `float()` trước khi so sánh.'
  },
  {
    title: 'Off-by-one in range()',
    category: 'logic',
    topic_slug: 'for-range',
    buggy_code: '# Print 1 to 5\nfor i in range(1, 5):\n    print(i)',
    error_message: 'Output: 1 2 3 4 (missing 5)',
    fixed_code: '# Print 1 to 5\nfor i in range(1, 6):\n    print(i)',
    explanation_md: '`range(a, b)` **không** gồm `b`. Muốn in đến 5 thì cận trên phải là 6.'
  },
  {
    title: 'Infinite while loop',
    category: 'logic',
    topic_slug: 'while',
    buggy_code: 'i = 0\nwhile i < 3:\n    print(i)',
    error_message: 'Program prints 0 forever and never stops',
    fixed_code: 'i = 0\nwhile i < 3:\n    print(i)\n    i += 1',
    explanation_md: 'Biến điều khiển `i` không bao giờ thay đổi nên `i < 3` luôn đúng. Thêm `i += 1` trong thân vòng lặp.'
  }
];

const predictions = [
  {
    title: 'Accumulate in a for loop',
    topic_slug: 'for-range',
    code: 'total = 0\nfor i in range(1, 4):\n    total += i * 2\n    print(i, total)',
    answer: '1 2\n2 6\n3 12',
    trace: 'Loop | i | i * 2 | total | printed\n1 | 1 | 2 | 2 | 1 2\n2 | 2 | 4 | 6 | 2 6\n3 | 3 | 6 | 12 | 3 12',
    explanation_md: '`range(1, 4)` cho i = 1, 2, 3. Mỗi vòng cộng thêm `i * 2` vào total rồi in ra.'
  },
  {
    title: 'continue and break together',
    topic_slug: 'break-continue',
    code: 'for n in range(1, 10):\n    if n % 3 == 0:\n        continue\n    if n > 7:\n        break\n    print(n, end=" ")',
    answer: '1 2 4 5 7',
    trace: 'n | n % 3 == 0 | n > 7 | action\n1 | False | False | print 1\n2 | False | False | print 2\n3 | True | – | continue\n4 | False | False | print 4\n5 | False | False | print 5\n6 | True | – | continue\n7 | False | False | print 7\n8 | False | True | break',
    explanation_md: 'Các bội của 3 bị bỏ qua bởi `continue`. Khi n = 8 thì `n > 7` đúng nên `break` dừng vòng lặp, 9 không bao giờ được xét.'
  },
  {
    title: 'while with integer division',
    topic_slug: 'while',
    code: 'n = 37\nbits = ""\nwhile n > 0:\n    bits = str(n % 2) + bits\n    n //= 2\nprint(bits)',
    answer: '100101',
    trace: 'Loop | n (before) | n % 2 | bits | n (after)\n1 | 37 | 1 | 1 | 18\n2 | 18 | 0 | 01 | 9\n3 | 9 | 1 | 101 | 4\n4 | 4 | 0 | 0101 | 2\n5 | 2 | 0 | 00101 | 1\n6 | 1 | 1 | 100101 | 0',
    explanation_md: 'Đây chính là thuật toán đổi hệ 10 sang hệ 2 (chia liên tiếp cho 2) của CSI106, viết bằng Python.'
  }
];

const challenges = [
  {
    title: 'FizzBuzz value',
    level: 'basic',
    topic_slug: 'if-else',
    prompt_md: 'Viết hàm `fizzbuzz(n)` trả về `"FizzBuzz"` nếu n chia hết cho cả 3 và 5, `"Fizz"` nếu chỉ chia hết cho 3, `"Buzz"` nếu chỉ chia hết cho 5, còn lại trả về `str(n)`.',
    function_name: 'fizzbuzz',
    starter_code: 'def fizzbuzz(n):\n    # your code here\n    pass',
    tests: [
      { input: 'fizzbuzz(3)', expected: '"Fizz"' },
      { input: 'fizzbuzz(10)', expected: '"Buzz"' },
      { input: 'fizzbuzz(30)', expected: '"FizzBuzz"' },
      { input: 'fizzbuzz(7)', expected: '"7"' }
    ],
    hints: [
      'Kiểm tra trường hợp chia hết cho **cả 3 và 5** trước tiên.',
      'Dùng toán tử `%`: n % 3 == 0 nghĩa là n chia hết cho 3.'
    ],
    solution_code: 'def fizzbuzz(n):\n    if n % 15 == 0:\n        return "FizzBuzz"\n    if n % 3 == 0:\n        return "Fizz"\n    if n % 5 == 0:\n        return "Buzz"\n    return str(n)'
  },
  {
    title: 'Count vowels',
    level: 'medium',
    topic_slug: 'for-range',
    prompt_md: 'Viết hàm `count_vowels(s)` trả về số nguyên âm (a, e, i, o, u, không phân biệt hoa thường) trong chuỗi `s`.',
    function_name: 'count_vowels',
    starter_code: 'def count_vowels(s):\n    count = 0\n    # your code here\n    return count',
    tests: [
      { input: 'count_vowels("Python")', expected: '1' },
      { input: 'count_vowels("AI Club")', expected: '3' },
      { input: 'count_vowels("")', expected: '0' }
    ],
    hints: ['Duyệt từng ký tự bằng `for ch in s.lower():`', 'Kiểm tra `ch in "aeiou"`.'],
    solution_code: 'def count_vowels(s):\n    count = 0\n    for ch in s.lower():\n        if ch in "aeiou":\n            count += 1\n    return count'
  },
  {
    title: 'Sum of digits',
    level: 'advanced',
    topic_slug: 'while',
    prompt_md: 'Viết hàm `digit_sum(n)` trả về tổng các chữ số của số nguyên `n` (n có thể âm). **Không** đổi n sang chuỗi.',
    function_name: 'digit_sum',
    starter_code: 'def digit_sum(n):\n    # your code here\n    pass',
    tests: [
      { input: 'digit_sum(1234)', expected: '10' },
      { input: 'digit_sum(-905)', expected: '14' },
      { input: 'digit_sum(0)', expected: '0' }
    ],
    hints: ['Dùng `abs(n)` để bỏ dấu âm.', 'Lặp `while n > 0`: lấy `n % 10`, rồi `n //= 10`.'],
    solution_code: 'def digit_sum(n):\n    n = abs(n)\n    total = 0\n    while n > 0:\n        total += n % 10\n        n //= 10\n    return total'
  }
];

const vocabulary = [
  { term_en: 'condition', meaning_vi: 'điều kiện', explanation: 'Biểu thức có giá trị True hoặc False.', example: 'The loop runs while the condition is True.' },
  { term_en: 'indentation', meaning_vi: 'thụt lề', explanation: 'Khoảng trắng đầu dòng xác định khối lệnh trong Python.', example: 'IndentationError: expected an indented block' },
  { term_en: 'iteration', meaning_vi: 'lần lặp', explanation: 'Một lần chạy thân vòng lặp.', example: 'How many iterations does range(2, 8) produce?' },
  { term_en: 'infinite loop', meaning_vi: 'vòng lặp vô hạn', explanation: 'Vòng lặp có điều kiện không bao giờ sai.', example: 'Forgetting i += 1 causes an infinite loop.' },
  { term_en: 'off-by-one error', meaning_vi: 'lỗi lệch một đơn vị', explanation: 'Lặp thừa hoặc thiếu đúng một lần, thường do cận của range().', example: 'range(1, n) misses n – an off-by-one error.' }
];

const mistakes = [
  {
    category: 'concept',
    title: 'Using = instead of == in a condition',
    wrong: '`if x = 5:`',
    right: '`if x == 5:`',
    why: '`=` là phép gán, `==` là phép so sánh. Python báo SyntaxError cho `if x = 5:`.',
    avoid: 'Đọc to: "nếu x **bằng** 5" → dùng `==`.'
  },
  {
    category: 'condition',
    title: 'Wrong order of elif branches',
    wrong: '`if score >= 5:` đặt trước `elif score >= 8:` → 9 điểm bị xếp loại thấp.',
    right: 'Xét điều kiện **chặt nhất** trước: `>= 8`, rồi `>= 6.5`, rồi `>= 5`.',
    why: 'Python chỉ chạy nhánh đúng **đầu tiên**.',
    avoid: 'Sắp xếp các ngưỡng từ cao xuống thấp.'
  }
];

const questions = [
  {
    question: 'What does `list(range(3, 10, 3))` return?',
    options: ['[3, 6, 9]', '[3, 6, 9, 12]', '[3, 6]', '[0, 3, 6, 9]'],
    correct_index: 0,
    explanation: 'Bắt đầu từ 3, bước 3, dừng trước 10: 3, 6, 9.',
    difficulty: 'easy',
    topic_slug: 'for-range'
  },
  {
    question: 'How many times is "hi" printed?\n\n```python\ni = 0\nwhile i < 10:\n    print("hi")\n    i += 3\n```',
    options: ['3', '4', '10', 'Infinite'],
    correct_index: 1,
    explanation: 'i = 0, 3, 6, 9 thỏa i < 10 → 4 lần.',
    difficulty: 'medium',
    topic_slug: 'while'
  },
  {
    question: 'Which keyword skips the rest of the current iteration and moves to the next one?',
    options: ['break', 'pass', 'continue', 'return'],
    correct_index: 2,
    explanation: '`continue` chuyển sang lần lặp tiếp theo; `break` thoát vòng lặp.',
    difficulty: 'easy',
    topic_slug: 'break-continue'
  },
  {
    question: 'What is printed?\n\n```python\nx = 7\nif x > 5:\n    print("A")\nelif x > 3:\n    print("B")\nelse:\n    print("C")\n```',
    options: ['A', 'B', 'A B', 'C'],
    correct_index: 0,
    explanation: 'Nhánh đầu tiên đúng là `x > 5`, các nhánh sau bị bỏ qua.',
    difficulty: 'easy',
    topic_slug: 'if-else'
  }
];

module.exports = {
  subjectCode: 'PFP191',
  preset: 'pfp',
  source: SOURCE_CLUB,
  profile,
  chapters,
  demo: { chapterOrder: demoChapterOrder, topics, theory, syntax, codeExamples, debugging, predictions, challenges, vocabulary, mistakes, questions }
};
