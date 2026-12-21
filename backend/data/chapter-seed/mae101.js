/**
 * backend/data/chapter-seed/mae101.js
 * Seed data for the MAE101 Chapter-based Learning pilot.
 *
 * ⚠️ ILLUSTRATIVE DATA (dữ liệu minh họa):
 *  - Chapter list mirrors the 11 chapters already used by the MAE101 practice quizzes.
 *  - Chapter 7 (Derivatives) carries demo content written by the club to show every module.
 *  - Everything is seeded as `draft`. Academic team must confirm syllabus, wording and answers
 *    before anything is published to members.
 */

const r = String.raw;

const SOURCE_CLUB = { source_type: 'club', author_or_channel: '9.5 AI CLUB (demo)', license_note: 'CLB tự biên soạn – nội dung minh họa, chờ Ban Học thuật duyệt' };

const profile = {
  overview_md: r`**Mathematics for Engineering (MAE101)** – Toán cho kỹ thuật.

Môn học gồm hai mảng: **Đại số tuyến tính** (ma trận, định thức, không gian vector, trị riêng) và **Giải tích một biến** (giới hạn, đạo hàm, tích phân, phương trình vi phân). Trang này sắp xếp lý thuyết, video, từ vựng, công thức và bài tập theo từng chương để bạn học từ đầu, luyện theo chủ đề hoặc ôn thi nhanh.

> Nội dung đang ở giai đoạn thử nghiệm. Đề cương và thứ tự chương chính thức do Ban Học thuật xác nhận.`,
  objectives: [
    'Thực hiện thành thạo các phép toán ma trận, tính định thức và giải hệ phương trình tuyến tính.',
    'Hiểu không gian vector, cơ sở, số chiều; tính trị riêng, vector riêng và chéo hóa ma trận.',
    'Tính giới hạn, xét tính liên tục, tính đạo hàm và ứng dụng vào cực trị, tối ưu.',
    'Tính tích phân bằng các kỹ thuật cơ bản và áp dụng vào diện tích, thể tích, phương trình vi phân đơn giản.',
    'Đọc hiểu đề thi tiếng Anh chuyên ngành Toán.'
  ],
  prerequisites: [
    'Đại số và hàm số THPT (hàm mũ, logarit, lượng giác).',
    'Giới hạn, đạo hàm, tích phân cơ bản ở mức lớp 11–12.',
    'Thuật ngữ tiếng Anh cơ bản: function, equation, matrix, vector.'
  ]
};

const chapters = [
  { order: 1, title_en: 'Matrices & Matrix Operations', title_vi: 'Ma trận & Các phép toán ma trận' },
  { order: 2, title_en: 'Determinants & Systems of Linear Equations', title_vi: 'Định thức & Hệ phương trình tuyến tính' },
  { order: 3, title_en: 'Vector Spaces & Orthogonality', title_vi: 'Không gian Vector & Trực giao' },
  { order: 4, title_en: 'Eigenvalues, Eigenvectors & Diagonalization', title_vi: 'Trị riêng, Vector riêng & Chéo hóa' },
  { order: 5, title_en: 'Vectors & Geometry in Space', title_vi: 'Vector & Hình học trong không gian' },
  { order: 6, title_en: 'Functions, Limits & Continuity', title_vi: 'Hàm số, Giới hạn & Tính liên tục' },
  {
    order: 7,
    title_en: 'Derivatives & Differentiation Rules',
    title_vi: 'Đạo hàm & Quy tắc tính đạo hàm',
    summary: 'Định nghĩa đạo hàm qua giới hạn, ý nghĩa hình học (hệ số góc tiếp tuyến), các quy tắc tính đạo hàm, đạo hàm hàm hợp và đạo hàm ẩn.',
    objectives: [
      'Phát biểu định nghĩa đạo hàm bằng giới hạn và giải thích ý nghĩa hình học.',
      'Áp dụng đúng quy tắc tổng, tích, thương và quy tắc hàm hợp.',
      'Viết phương trình tiếp tuyến của đồ thị tại một điểm.',
      'Tính đạo hàm của hàm cho dưới dạng ẩn.'
    ]
  },
  { order: 8, title_en: 'Applications of Derivatives, Extrema & Optimization', title_vi: 'Ứng dụng đạo hàm, Cực trị & Tối ưu' },
  { order: 9, title_en: 'Integrals & Integration Techniques', title_vi: 'Tích phân & Kỹ thuật tính tích phân' },
  { order: 10, title_en: 'Applications of Integrals & Differential Equations', title_vi: 'Ứng dụng tích phân & Phương trình vi phân' },
  { order: 11, title_en: 'Comprehensive Review', title_vi: 'Ôn tập tổng hợp Toán kỹ thuật' }
];

// Demo content for chapter 7 ------------------------------------------------------------
const demoChapterOrder = 7;

const topics = [
  { slug: 'definition', title_en: 'Definition of the Derivative', title_vi: 'Định nghĩa đạo hàm' },
  { slug: 'rules', title_en: 'Differentiation Rules', title_vi: 'Quy tắc tính đạo hàm' },
  { slug: 'chain-rule', title_en: 'The Chain Rule', title_vi: 'Đạo hàm hàm hợp' },
  { slug: 'implicit', title_en: 'Implicit Differentiation', title_vi: 'Đạo hàm ẩn' }
];

const theory = [
  {
    topic: 'definition',
    payload: {
      heading: 'Definition – Định nghĩa',
      kind: 'definition',
      body_md: r`Cho hàm số \(f\) xác định trên một khoảng chứa \(a\). **Đạo hàm** (*derivative*) của \(f\) tại \(a\) là

\[ f'(a) = \lim_{h \to 0} \frac{f(a+h) - f(a)}{h} \]

nếu giới hạn này tồn tại và hữu hạn. Khi đó ta nói \(f\) **khả vi** (*differentiable*) tại \(a\).

Biểu thức \(\dfrac{f(a+h)-f(a)}{h}\) gọi là **tỉ sai phân** (*difference quotient*): đó là hệ số góc của cát tuyến đi qua hai điểm \((a, f(a))\) và \((a+h, f(a+h))\).`
    }
  },
  {
    topic: 'definition',
    payload: {
      heading: 'Geometric meaning – Ý nghĩa hình học',
      kind: 'text',
      body_md: r`Khi \(h \to 0\), cát tuyến tiến dần tới **tiếp tuyến** (*tangent line*). Vì vậy \(f'(a)\) là **hệ số góc** (*slope*) của tiếp tuyến với đồ thị tại điểm \((a, f(a))\):

\[ y = f(a) + f'(a)\,(x - a). \]

Về mặt vật lý, \(f'(a)\) là **tốc độ biến thiên tức thời** (*instantaneous rate of change*) của \(f\) tại \(a\).`
    }
  },
  {
    topic: 'definition',
    payload: {
      heading: 'Differentiable implies continuous – Khả vi thì liên tục',
      kind: 'theorem',
      body_md: r`**Định lý.** Nếu \(f\) khả vi tại \(a\) thì \(f\) liên tục tại \(a\).

Chiều ngược lại **không đúng**: \(f(x) = |x|\) liên tục tại \(0\) nhưng không khả vi tại \(0\) vì đạo hàm trái bằng \(-1\) còn đạo hàm phải bằng \(1\).`
    }
  },
  {
    topic: 'rules',
    payload: {
      heading: 'Basic rules – Các quy tắc cơ bản',
      kind: 'text',
      body_md: r`Với \(f, g\) khả vi và \(c\) là hằng số:

- **Constant multiple**: \((c f)' = c f'\)
- **Sum / difference**: \((f \pm g)' = f' \pm g'\)
- **Product rule**: \((f g)' = f' g + f g'\)
- **Quotient rule**: \(\left(\dfrac{f}{g}\right)' = \dfrac{f' g - f g'}{g^2}\), với \(g \neq 0\)

Lưu ý: đạo hàm của một tích **không** bằng tích các đạo hàm.`
    }
  },
  {
    topic: 'rules',
    payload: {
      heading: 'Derivatives of common functions – Đạo hàm hàm sơ cấp',
      kind: 'text',
      body_md: r`- \((x^n)' = n x^{n-1}\) với mọi số thực \(n\) (trên miền xác định)
- \((e^x)' = e^x\), \((a^x)' = a^x \ln a\)
- \((\ln x)' = \dfrac{1}{x}\) với \(x > 0\)
- \((\sin x)' = \cos x\), \((\cos x)' = -\sin x\), \((\tan x)' = \dfrac{1}{\cos^2 x}\)`
    }
  },
  {
    topic: 'chain-rule',
    payload: {
      heading: 'The Chain Rule – Quy tắc hàm hợp',
      kind: 'theorem',
      body_md: r`Nếu \(g\) khả vi tại \(x\) và \(f\) khả vi tại \(g(x)\) thì hàm hợp \(F(x) = f(g(x))\) khả vi tại \(x\) và

\[ F'(x) = f'(g(x)) \cdot g'(x). \]

Theo ký hiệu Leibniz, với \(y = f(u)\), \(u = g(x)\): \(\dfrac{dy}{dx} = \dfrac{dy}{du} \cdot \dfrac{du}{dx}\).

Mẹo: "đạo hàm hàm ngoài (giữ nguyên hàm trong) nhân đạo hàm hàm trong".`
    }
  },
  {
    topic: 'implicit',
    payload: {
      heading: 'Implicit differentiation – Đạo hàm hàm ẩn',
      kind: 'text',
      body_md: r`Khi \(y\) được cho ẩn qua phương trình \(F(x, y) = 0\), ta đạo hàm hai vế theo \(x\), **coi \(y\) là hàm của \(x\)** và dùng quy tắc hàm hợp cho mọi số hạng chứa \(y\), rồi giải ra \(y'\).

Ví dụ: \(x^2 + y^2 = 25 \Rightarrow 2x + 2y\,y' = 0 \Rightarrow y' = -\dfrac{x}{y}\) (với \(y \neq 0\)).`
    }
  }
];

const vocabulary = [
  { term_en: 'derivative', meaning_vi: 'đạo hàm', explanation: 'Giới hạn của tỉ sai phân khi h → 0.', example: 'Find the derivative of f(x) = x^3 at x = 2.' },
  { term_en: 'differentiable', meaning_vi: 'khả vi', explanation: 'Có đạo hàm tại điểm hoặc trên khoảng đang xét.', example: 'Is f(x) = |x| differentiable at x = 0?' },
  { term_en: 'difference quotient', meaning_vi: 'tỉ sai phân', explanation: '(f(a+h) − f(a)) / h, hệ số góc của cát tuyến.', example: 'Simplify the difference quotient of f(x) = x^2.' },
  { term_en: 'tangent line', meaning_vi: 'tiếp tuyến', explanation: 'Đường thẳng tiếp xúc đồ thị tại một điểm, hệ số góc bằng đạo hàm.', example: 'Find the equation of the tangent line at x = 1.' },
  { term_en: 'slope', meaning_vi: 'hệ số góc', explanation: 'Độ dốc của đường thẳng.', example: 'The slope of the tangent line is 4.' },
  { term_en: 'rate of change', meaning_vi: 'tốc độ biến thiên', explanation: 'Đại lượng thay đổi bao nhiêu khi biến thay đổi một đơn vị.', example: 'Find the instantaneous rate of change of the volume.' },
  { term_en: 'product rule', meaning_vi: 'quy tắc đạo hàm của tích', explanation: "(fg)' = f'g + fg'", example: 'Use the product rule to differentiate x·sin x.' },
  { term_en: 'quotient rule', meaning_vi: 'quy tắc đạo hàm của thương', explanation: "(f/g)' = (f'g − fg') / g²", example: 'Apply the quotient rule to (x+1)/(x−1).' },
  { term_en: 'chain rule', meaning_vi: 'quy tắc hàm hợp', explanation: "(f(g(x)))' = f'(g(x))·g'(x)", example: 'Differentiate sin(x^2) using the chain rule.' },
  { term_en: 'implicit differentiation', meaning_vi: 'đạo hàm hàm ẩn', explanation: 'Đạo hàm hai vế, coi y là hàm của x.', example: 'Use implicit differentiation to find dy/dx if x^2 + y^2 = 25.' },
  { term_en: 'higher-order derivative', meaning_vi: 'đạo hàm cấp cao', explanation: "Đạo hàm của đạo hàm: f'', f''', ...", example: "Find f''(x) for f(x) = e^{2x}." }
];

const formulas = [
  { group: 'Definition', name: 'Limit definition', latex: r`f'(a) = \lim_{h \to 0} \frac{f(a+h) - f(a)}{h}`, conditions: 'Giới hạn tồn tại và hữu hạn.', example: '' },
  { group: 'Definition', name: 'Tangent line', latex: r`y = f(a) + f'(a)(x - a)`, conditions: 'f khả vi tại a.', example: r`\(f(x)=x^2,\ a=1 \Rightarrow y = 2x - 1\)` },
  { group: 'Rules', name: 'Power rule', latex: r`(x^n)' = n x^{n-1}`, conditions: 'n là số thực, x thuộc miền xác định.', example: r`\((\sqrt{x})' = \tfrac{1}{2\sqrt{x}}\)` },
  { group: 'Rules', name: 'Product rule', latex: r`(fg)' = f'g + fg'`, conditions: 'f, g khả vi.', example: r`\((x e^x)' = e^x + x e^x\)` },
  { group: 'Rules', name: 'Quotient rule', latex: r`\left(\frac{f}{g}\right)' = \frac{f'g - fg'}{g^2}`, conditions: r`\(g(x) \neq 0\)`, example: '' },
  { group: 'Rules', name: 'Chain rule', latex: r`\big(f(g(x))\big)' = f'(g(x))\, g'(x)`, conditions: 'g khả vi tại x, f khả vi tại g(x).', example: r`\((\sin x^2)' = 2x\cos x^2\)` },
  { group: 'Elementary functions', name: 'Exponential', latex: r`(e^x)' = e^x,\quad (a^x)' = a^x \ln a`, conditions: r`\(a > 0,\ a \neq 1\)`, example: '' },
  { group: 'Elementary functions', name: 'Logarithm', latex: r`(\ln x)' = \frac{1}{x}`, conditions: r`\(x > 0\)`, example: r`\((\ln|x|)' = \tfrac{1}{x},\ x \neq 0\)` },
  { group: 'Elementary functions', name: 'Trigonometric', latex: r`(\sin x)' = \cos x,\quad (\cos x)' = -\sin x,\quad (\tan x)' = \frac{1}{\cos^2 x}`, conditions: r`Với \(\tan x\): cần \(\cos x \neq 0\).`, example: '' }
];

const mistakes = [
  {
    category: 'calculation',
    title: 'Đạo hàm của tích bằng tích các đạo hàm',
    wrong: r`\((x^2 \sin x)' = 2x \cos x\)`,
    right: r`\((x^2 \sin x)' = 2x \sin x + x^2 \cos x\)`,
    why: 'Nhầm quy tắc tích với quy tắc tổng.',
    avoid: r`Luôn viết rõ \(f, g\) rồi áp dụng \((fg)' = f'g + fg'\).`
  },
  {
    category: 'concept',
    title: 'Quên nhân đạo hàm hàm trong',
    wrong: r`\((\sin 3x)' = \cos 3x\)`,
    right: r`\((\sin 3x)' = 3\cos 3x\)`,
    why: r`Bỏ sót bước nhân \(g'(x)\) trong quy tắc hàm hợp.`,
    avoid: r`Gạch chân hàm trong \(u = g(x)\) trước khi đạo hàm, cuối cùng kiểm tra đã nhân \(u'\) chưa.`
  },
  {
    category: 'condition',
    title: 'Cho rằng liên tục thì khả vi',
    wrong: r`\(f(x) = |x|\) liên tục tại \(0\) nên \(f'(0) = 0\)`,
    right: r`\(f'_-(0) = -1 \neq 1 = f'_+(0)\) nên \(f\) không khả vi tại \(0\)`,
    why: 'Khả vi ⇒ liên tục, nhưng liên tục không suy ra khả vi.',
    avoid: 'Ở điểm gãy (hàm trị tuyệt đối, hàm từng khúc) hãy tính đạo hàm trái và phải.'
  },
  {
    category: 'reading',
    title: 'Nhầm "slope of the tangent line" với "equation of the tangent line"',
    wrong: r`Đề hỏi *equation* nhưng chỉ trả lời \(f'(1) = 2\)`,
    right: r`\(y = f(1) + f'(1)(x - 1)\)`,
    why: 'Đọc lướt đề tiếng Anh, bỏ qua yêu cầu viết phương trình.',
    avoid: 'Gạch chân động từ và danh từ chính trong đề: find the slope / find the equation.'
  }
];

const examples = [
  {
    title: 'Đạo hàm bằng định nghĩa',
    kind: 'Definition of derivative',
    level: 'basic',
    topic_slug: 'definition',
    problem: r`Use the definition of the derivative to find \(f'(x)\) for \(f(x) = x^2 + 3x\).`,
    hint: r`Viết tỉ sai phân, khai triển rồi rút gọn \(h\) trước khi cho \(h \to 0\).`,
    solution_steps: [
      r`\(f(x+h) = (x+h)^2 + 3(x+h) = x^2 + 2xh + h^2 + 3x + 3h\)`,
      r`\(f(x+h) - f(x) = 2xh + h^2 + 3h\)`,
      r`\(\dfrac{f(x+h) - f(x)}{h} = 2x + h + 3\) (với \(h \neq 0\))`,
      r`\(f'(x) = \lim_{h \to 0} (2x + h + 3) = 2x + 3\)`
    ],
    answer: r`\(f'(x) = 2x + 3\)`
  },
  {
    title: 'Phương trình tiếp tuyến',
    kind: 'Tangent line',
    level: 'medium',
    topic_slug: 'definition',
    problem: r`Find the equation of the tangent line to \(y = \dfrac{x}{x+1}\) at \(x = 1\).`,
    hint: r`Tính \(f(1)\) và \(f'(1)\) bằng quy tắc thương.`,
    solution_steps: [
      r`\(f(1) = \dfrac{1}{2}\)`,
      r`\(f'(x) = \dfrac{1\cdot(x+1) - x \cdot 1}{(x+1)^2} = \dfrac{1}{(x+1)^2}\)`,
      r`\(f'(1) = \dfrac{1}{4}\)`,
      r`\(y = \dfrac{1}{2} + \dfrac{1}{4}(x - 1)\)`
    ],
    answer: r`\(y = \dfrac{1}{4}x + \dfrac{1}{4}\)`
  },
  {
    title: 'Hàm hợp nhiều lớp',
    kind: 'Chain rule',
    level: 'advanced',
    topic_slug: 'chain-rule',
    problem: r`Differentiate \(y = \ln\!\left(\sin^2 x\right)\) on an interval where \(\sin x \neq 0\).`,
    hint: r`Đặt \(u = \sin^2 x\); khi đạo hàm \(\sin^2 x\) lại cần quy tắc hàm hợp lần nữa.`,
    solution_steps: [
      r`Đặt \(u = \sin^2 x\), khi đó \(y = \ln u\) và \(\dfrac{dy}{du} = \dfrac{1}{u}\).`,
      r`\(\dfrac{du}{dx} = 2\sin x \cos x\)`,
      r`\(y' = \dfrac{2 \sin x \cos x}{\sin^2 x} = \dfrac{2\cos x}{\sin x}\)`
    ],
    answer: r`\(y' = 2\cot x\)`
  }
];

// Chapter Test bank (illustrative, single answer). correct_index is 0-based.
const questions = [
  {
    question: r`Find \(f'(x)\) if \(f(x) = 3x^4 - 5x + 2\).`,
    options: [r`\(12x^3 - 5\)`, r`\(12x^3 + 2\)`, r`\(3x^3 - 5\)`, r`\(4x^3 - 5\)`],
    correct_index: 0,
    explanation: r`Quy tắc lũy thừa: \((3x^4)' = 12x^3\), \((-5x)' = -5\), hằng số có đạo hàm 0.`,
    difficulty: 'easy',
    topic_slug: 'rules'
  },
  {
    question: r`Which limit defines \(f'(a)\)?`,
    options: [r`\(\lim_{h \to 0} \dfrac{f(a+h) - f(a)}{h}\)`, r`\(\lim_{h \to 0} \dfrac{f(a+h) + f(a)}{h}\)`, r`\(\lim_{h \to \infty} \dfrac{f(a+h) - f(a)}{h}\)`, r`\(\dfrac{f(a+1) - f(a)}{1}\)`],
    correct_index: 0,
    explanation: r`Đạo hàm tại \(a\) là giới hạn của tỉ sai phân khi \(h \to 0\).`,
    difficulty: 'easy',
    topic_slug: 'definition'
  },
  {
    question: r`Differentiate \(y = \sin(x^2)\).`,
    options: [r`\(\cos(x^2)\)`, r`\(2x\cos(x^2)\)`, r`\(-2x\cos(x^2)\)`, r`\(2x\sin(x^2)\)`],
    correct_index: 1,
    explanation: r`Hàm hợp: \(y' = \cos(x^2)\cdot (x^2)' = 2x\cos(x^2)\).`,
    difficulty: 'medium',
    topic_slug: 'chain-rule'
  },
  {
    question: r`If \(x^2 + y^2 = 25\), find \(\dfrac{dy}{dx}\) at the point \((3, 4)\).`,
    options: [r`\(-\dfrac{3}{4}\)`, r`\(\dfrac{3}{4}\)`, r`\(-\dfrac{4}{3}\)`, r`\(\dfrac{4}{3}\)`],
    correct_index: 0,
    explanation: r`Đạo hàm ẩn: \(2x + 2y\,y' = 0 \Rightarrow y' = -\dfrac{x}{y} = -\dfrac{3}{4}\).`,
    difficulty: 'medium',
    topic_slug: 'implicit'
  },
  {
    question: r`Find the derivative of \(y = x e^x\).`,
    options: [r`\(e^x\)`, r`\(x e^x\)`, r`\((x+1)e^x\)`, r`\((x-1)e^x\)`],
    correct_index: 2,
    explanation: r`Quy tắc tích: \((x)'e^x + x(e^x)' = e^x + x e^x = (x+1)e^x\).`,
    difficulty: 'easy',
    topic_slug: 'rules'
  },
  {
    question: r`Find \(\dfrac{d}{dx}\left[\dfrac{x}{x+1}\right]\).`,
    options: [r`\(\dfrac{1}{(x+1)^2}\)`, r`\(\dfrac{-1}{(x+1)^2}\)`, r`\(\dfrac{2x+1}{(x+1)^2}\)`, r`\(1\)`],
    correct_index: 0,
    explanation: r`Quy tắc thương: \(\dfrac{(x+1) - x}{(x+1)^2} = \dfrac{1}{(x+1)^2}\).`,
    difficulty: 'medium',
    topic_slug: 'rules'
  }
];

module.exports = {
  subjectCode: 'MAE101',
  preset: 'math',
  source: SOURCE_CLUB,
  profile,
  chapters,
  demo: { chapterOrder: demoChapterOrder, topics, theory, vocabulary, formulas, mistakes, examples, questions }
};
