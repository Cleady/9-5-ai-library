const db = require('./db');
const fs = require('fs');
const path = require('path');
const {
  ICON_PRESETS,
  LEGACY_ICON_MAP,
  CANONICAL_SUBJECTS,
  normalizeSubjectCode,
  getCanonicalSubject,
  normalizeIconKey,
  isLegacyBrightGradient,
  hasVietnameseDiacritics,
  normalizeTermLabel,
  readQuizzesIndexFresh
} = require('./subjectPresets');
const { ensureChapterLearningSchema } = require('./chapterLearningSchema');

const STORE_PATH = path.join(__dirname, '../data/lms-store.json');

async function initDatabase() {
  try {
    // 1. Tạo bảng courses
    await db.query(`
      CREATE TABLE IF NOT EXISTS courses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        title VARCHAR(255) NOT NULL,
        term VARCHAR(50) DEFAULT 'Term 2',
        description TEXT,
        icon VARCHAR(100) DEFAULT 'book',
        gradient_from VARCHAR(50) DEFAULT '#dbeafe',
        gradient_to VARCHAR(50) DEFAULT '#bfdbfe',
        status VARCHAR(20) DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Tạo bảng lectures
    await db.query(`
      CREATE TABLE IF NOT EXISTS lectures (
        id INT AUTO_INCREMENT PRIMARY KEY,
        course_id INT NOT NULL,
        chapter_order INT DEFAULT 1,
        title VARCHAR(255) NOT NULL,
        type VARCHAR(50) DEFAULT 'video',
        duration_min INT DEFAULT 18,
        video_url TEXT,
        description TEXT,
        key_takeaways JSON,
        overview_html LONGTEXT,
        video_source VARCHAR(20) NOT NULL DEFAULT 'file',
        youtube_id VARCHAR(16) NULL,
        thumbnail_url VARCHAR(500) NULL,
        status VARCHAR(20) DEFAULT 'in-progress',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (course_id),
        CONSTRAINT fk_lecture_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Bảng lecture_resources
    await db.query(`
      CREATE TABLE IF NOT EXISTS lecture_resources (
        id INT AUTO_INCREMENT PRIMARY KEY,
        lecture_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        type VARCHAR(50) DEFAULT 'pdf',
        size VARCHAR(50) DEFAULT '1.0 MB',
        url TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (lecture_id),
        CONSTRAINT fk_resource_lecture FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Bảng lecture_comments
    await db.query(`
      CREATE TABLE IF NOT EXISTS lecture_comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        lecture_id INT NOT NULL,
        user_id INT DEFAULT NULL,
        user_name VARCHAR(100) NOT NULL,
        user_role VARCHAR(50) DEFAULT 'member',
        user_avatar VARCHAR(255) DEFAULT 'A',
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (lecture_id),
        CONSTRAINT fk_comment_lecture FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // === CÁC BẢNG DÀNH CHO PHÂN HỆ COMMUNITY ===
    // 5. Bảng community_posts
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_posts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        kind ENUM('post', 'photo', 'link', 'question', 'poll') DEFAULT 'post',
        content TEXT NOT NULL,
        media_url TEXT NULL,
        link_url TEXT NULL,
        is_pinned TINYINT(1) NOT NULL DEFAULT 0,
        pinned_at TIMESTAMP NULL DEFAULT NULL,
        pinned_by INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_com_post_user (user_id),
        INDEX idx_com_post_created (created_at),
        INDEX idx_com_posts_pinned (is_pinned, pinned_at),
        CONSTRAINT fk_com_posts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_posts_pinned_by FOREIGN KEY (pinned_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Bảng community_post_tags (dùng cho hashtag và trending, tag lưu lowercase, không có #)
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_post_tags (
        post_id INT NOT NULL,
        tag VARCHAR(50) NOT NULL,
        PRIMARY KEY (post_id, tag),
        INDEX idx_com_tags_tag (tag),
        CONSTRAINT fk_com_post_tags_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Bảng community_comments
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        post_id INT NOT NULL,
        user_id INT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_com_comments_post (post_id),
        INDEX idx_com_comments_user (user_id),
        CONSTRAINT fk_com_comments_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Bảng community_likes (khóa chính tổ hợp post_id, user_id)
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_likes (
        post_id INT NOT NULL,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (post_id, user_id),
        INDEX idx_com_likes_user (user_id),
        CONSTRAINT fk_com_likes_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_likes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Bảng community_poll_options
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_poll_options (
        id INT AUTO_INCREMENT PRIMARY KEY,
        post_id INT NOT NULL,
        label VARCHAR(255) NOT NULL,
        INDEX idx_com_poll_opt_post (post_id),
        CONSTRAINT fk_com_poll_opt_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Bảng community_poll_votes (mỗi user 1 phiếu/poll)
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_poll_votes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        option_id INT NOT NULL,
        post_id INT NOT NULL,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_com_poll_user (post_id, user_id),
        INDEX idx_com_poll_vote_opt (option_id),
        INDEX idx_com_poll_vote_user (user_id),
        CONSTRAINT fk_com_poll_votes_option FOREIGN KEY (option_id) REFERENCES community_poll_options(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_poll_votes_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_poll_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Bảng community_discussions
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_discussions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        title VARCHAR(255) NOT NULL,
        body TEXT NOT NULL,
        tag VARCHAR(50) DEFAULT 'general',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_com_disc_user (user_id),
        INDEX idx_com_disc_tag (tag),
        INDEX idx_com_disc_created (created_at),
        CONSTRAINT fk_com_disc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Bảng community_discussion_replies
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_discussion_replies (
        id INT AUTO_INCREMENT PRIMARY KEY,
        discussion_id INT NOT NULL,
        user_id INT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_com_disc_reply_disc (discussion_id),
        INDEX idx_com_disc_reply_user (user_id),
        CONSTRAINT fk_com_disc_replies_disc FOREIGN KEY (discussion_id) REFERENCES community_discussions(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_disc_replies_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Bảng community_groups
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_groups (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT NULL,
        created_by INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_com_groups_creator (created_by),
        CONSTRAINT fk_com_groups_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. Bảng community_group_members
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_group_members (
        group_id INT NOT NULL,
        user_id INT NOT NULL,
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (group_id, user_id),
        INDEX idx_com_members_user (user_id),
        CONSTRAINT fk_com_group_members_group FOREIGN KEY (group_id) REFERENCES community_groups(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_group_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 15. Bảng community_notifications
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        actor_id INT NOT NULL,
        type ENUM('like', 'comment', 'reply', 'mention', 'group', 'post', 'lecture', 'resource', 'moderation') NOT NULL,
        post_id INT NULL,
        lecture_id INT NULL,
        resource_id INT NULL,
        meta VARCHAR(255) NULL,
        is_read TINYINT(1) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_com_notif_user_read (user_id, is_read),
        INDEX idx_com_notif_user_created (user_id, created_at),
        INDEX idx_com_notif_actor (actor_id),
        INDEX idx_com_notif_post (post_id),
        INDEX idx_com_notif_lecture (lecture_id),
        INDEX idx_com_notif_resource (resource_id),
        CONSTRAINT fk_com_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_notif_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_notif_post FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_notif_lecture FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON DELETE CASCADE,
        CONSTRAINT fk_com_notif_resource FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // === CÁC BẢNG DÀNH CHO PHÂN HỆ RESOURCES (KHO TÀI LIỆU HỌC TẬP) ===
    // 16. Bảng resources
    await db.query(`
      CREATE TABLE IF NOT EXISTS resources (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        type ENUM('document', 'code', 'template', 'dataset') NOT NULL,
        extension VARCHAR(10) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        stored_name VARCHAR(255) NOT NULL UNIQUE,
        file_size_bytes BIGINT NOT NULL,
        mime_type VARCHAR(100),
        subject VARCHAR(100),
        downloads INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_resources_type (type),
        INDEX idx_resources_subject (subject),
        INDEX idx_resources_created (created_at),
        CONSTRAINT fk_resources_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 17. Bảng resource_favorites (khóa chính tổ hợp resource_id, user_id)
    await db.query(`
      CREATE TABLE IF NOT EXISTS resource_favorites (
        resource_id INT NOT NULL,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (resource_id, user_id),
        INDEX idx_res_fav_user (user_id),
        CONSTRAINT fk_res_fav_resource FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE,
        CONSTRAINT fk_res_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 18. Bảng user_favorites (lưu trữ yêu thích môn học Lectures và môn thực hành Practice)
    await db.query(`
      CREATE TABLE IF NOT EXISTS user_favorites (
        user_id INT NOT NULL,
        item_type ENUM('lecture_course', 'practice_subject') NOT NULL,
        item_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, item_type, item_id),
        INDEX idx_user_fav_lookup (user_id, item_type),
        CONSTRAINT fk_user_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Khởi tạo thư mục lưu trữ file thật của Resources nếu chưa có
    const resourceStorageDir = path.join(__dirname, '../storage/resources');
    if (!fs.existsSync(resourceStorageDir)) {
      fs.mkdirSync(resourceStorageDir, { recursive: true });
    }

    // 18. Kiểm tra nếu chưa có môn nào thì Seed CEA201
    const [courses] = await db.query('SELECT COUNT(*) as count FROM courses');
    if (courses[0].count === 0) {
      console.log('🌱 Seeding initial CEA201 course into Database...');
      const [courseRes] = await db.query(`
        INSERT INTO courses (code, name, title, term, description, icon, gradient_from, gradient_to, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        'CEA201',
        'CEA201',
        'Computer Organization and Architecture',
        'Term 2',
        'Digital logic, processor architecture, memory hierarchy, and low-level system organization.',
        'chip',
        '#dbeafe',
        '#bfdbfe',
        'active'
      ]);

      const courseId = courseRes.insertId;

      // Đọc overviewHtml từ lectures-data.js hoặc dựng template chuẩn
      const defaultOverviewHtml = `
<div class="lec-feynman-container">
  <div class="lec-feynman-banner">
    <div class="lec-feynman-tag"><span class="lec-tag-icon">⚡</span> PHƯƠNG PHÁP FEYNMAN · KIẾN THỨC CỐT LÕI</div>
    <h2 class="lec-feynman-headline">BÀI GIẢNG: HỆ THỐNG SỐ (NUMBER SYSTEMS)</h2>
    <p class="lec-feynman-desc">Hệ thống hóa toàn diện bản chất biểu diễn dữ liệu trong kiến trúc máy tính: Hiểu rõ cơ số, trọng số vị trí và thành thạo các thuật toán chuyển đổi giữa hệ Nhị phân, Thập phân và Thập lục phân.</p>
  </div>

  <!-- PHẦN 1 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">1</span>
      <div>
        <h3 class="lec-section-title">Hệ thống số theo vị trí (Positional Number Systems)</h3>
        <p class="lec-section-subtitle">Nguyên lý nền tảng của mọi hệ thống đếm số trong toán học và tin học</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-concept-box">
        <h4>💡 Khái niệm cơ bản</h4>
        <p>Mỗi số được biểu diễn bằng một chuỗi chữ số. Giá trị thực tế của từng chữ số ở vị trí $i$ phụ thuộc vào một <strong>trọng số</strong> tương ứng là $r^i$, trong đó $r$ được gọi là <strong>cơ số</strong> (<em>radix</em> hoặc <em>base</em>).</p>
      </div>
      <div class="lec-formula-card">
        <span class="lec-formula-label">Biểu thức tổng quát:</span>
        <div class="lec-math-display">
          $$\\left(\\dots a_3 a_2 a_1 a_0 \\,.\\, a_{-1} a_{-2} a_{-3} \\dots\\right)_r = \\sum_{i=-\\infty}^{+\\infty} a_i \\times r^i$$
        </div>
        <p class="lec-formula-note">Với điều kiện: $0 \\le a_i < r$. Dấu chấm phân tách phần nguyên và phần lẻ được gọi là <strong>dấu cơ số</strong> (<em>radix point</em>).</p>
      </div>
    </div>
  </section>

  <!-- PHẦN 2 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">2</span>
      <div>
        <h3 class="lec-section-title">Hệ Thập phân (Decimal) & Hệ Nhị phân (Binary)</h3>
        <p class="lec-section-subtitle">So sánh cơ số 10 trong đời sống và cơ số 2 trong máy tính điện tử</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-concept-box">
        <h4>💡 Hệ Thập phân (Decimal System — Cơ số 10)</h4>
        <p>Sử dụng 10 chữ số: <code>0, 1, 2, 3, 4, 5, 6, 7, 8, 9</code>. Mỗi vị trí được nhân với $10^i$.</p>
      </div>
      <div class="lec-concept-box">
        <h4>💡 Hệ Nhị phân (Binary System — Cơ số 2)</h4>
        <p>Là hệ đếm nền tảng trong máy tính, chỉ sử dụng 2 chữ số (bit): <code>0</code> và <code>1</code>. Các vị trí mang trọng số là lũy thừa của 2.</p>
      </div>
    </div>
  </section>

  <!-- PHẦN 3 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">3</span>
      <div>
        <h3 class="lec-section-title">Quy tắc Chuyển đổi Cơ số (Conversion Rules)</h3>
        <p class="lec-section-subtitle">Thuật toán chuyển đổi hai chiều giữa Decimal và Binary</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-algorithm-grid">
        <div class="lec-algo-card">
          <h4>Phần nguyên (Integer) — Phép chia lặp cho 2</h4>
          <ol>
            <li>Lấy số thập phân $N$ chia cho 2, ghi nhận thương số và số dư $R_0 \\in \\{0, 1\\}$.</li>
            <li>Tiếp tục lấy thương số chia cho 2 để tìm số dư tiếp theo $R_1$.</li>
            <li>Lặp lại cho đến khi thương số bằng 0.</li>
            <li><strong>Đọc kết quả:</strong> Xếp các số dư theo chiều <strong>từ dưới lên trên</strong> (từ LSD đến MSD).</li>
          </ol>
        </div>
        <div class="lec-algo-card">
          <h4>Phần lẻ (Fraction) — Phép nhân lặp với 2</h4>
          <ol>
            <li>Lấy phần lẻ $F$ nhân với 2. Phần nguyên của tích (0 hoặc 1) là chữ số nhị phân sau dấu chấm.</li>
            <li>Giữ lại phần lẻ của tích và tiếp tục nhân với 2.</li>
            <li>Lặp lại cho đến khi phần lẻ bằng 0 hoặc đạt độ chính xác yêu cầu.</li>
            <li><strong>Đọc kết quả:</strong> Ghi nhận các bit thu được <strong>từ trên xuống dưới</strong>.</li>
          </ol>
        </div>
      </div>
    </div>
  </section>

  <!-- PHẦN 4 -->
  <section class="lec-section-card">
    <div class="lec-section-header">
      <span class="lec-section-num">4</span>
      <div>
        <h3 class="lec-section-title">Hệ Thập lục phân (Hexadecimal Notation — Cơ số 16)</h3>
        <p class="lec-section-subtitle">Công cụ tối ưu hóa giúp biểu diễn chuỗi nhị phân ngắn gọn, trực quan</p>
      </div>
    </div>
    <div class="lec-card-body">
      <div class="lec-concept-box">
        <h4>🎯 Mục đích ra đời</h4>
        <p>Gom ngắn các chuỗi bit nhị phân dài giúp con người và lập trình viên dễ đọc, dễ viết và kiểm soát bộ nhớ.</p>
        <p>Quy tắc gom nhóm 4-bit (Nibble): Mỗi nhóm 4 bit nhị phân tương ứng với 1 ký tự Hex (0-9, A-F).</p>
      </div>
    </div>
  </section>
</div>
      `;

      const takeaways = JSON.stringify([
        'Hệ thống số theo vị trí (Positional Number Systems): Cơ số r, trọng số rⁱ, chữ số 0 ≤ aᵢ < r và dấu cơ số.',
        'Hệ Thập phân (Cơ số 10) & Hệ Nhị phân (Cơ số 2): Nền tảng biểu diễn nhị phân trong phần cứng máy tính.',
        'Quy tắc chuyển đổi cơ số: Phép chia lặp cho 2 (phần nguyên - đọc từ dưới lên) & phép nhân lặp cho 2 (phần lẻ - đọc từ trên xuống).',
        'Hệ Thập lục phân (Hexadecimal - Cơ số 16): Quy tắc gom nhóm 4-bit (Nibble) và bảng quy đổi giá trị chuẩn.'
      ]);

      const [lecRes] = await db.query(`
        INSERT INTO lectures (course_id, chapter_order, title, type, duration_min, video_url, description, key_takeaways, overview_html, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        courseId,
        1,
        'Computer Organization and Architecture: Number Systems',
        'video',
        18,
        '/document/Lectures/Ky_II/CEA201/test/Giải_mã_Hệ_thống_Số.mp4',
        'Hệ thống hóa toàn bộ kiến thức cốt lõi về Hệ thống số (Number Systems) theo phương pháp Feynman: Hệ đếm theo vị trí, Hệ thập phân, Hệ nhị phân, Quy tắc chuyển đổi cơ số và Hệ thập lục phân trong kiến trúc máy tính.',
        takeaways,
        defaultOverviewHtml,
        'in-progress'
      ]);

      const lectureId = lecRes.insertId;

      // Resources
      await db.query(`
        INSERT INTO lecture_resources (lecture_id, title, type, size, url)
        VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)
      `, [
        lectureId, 'Video Bài giảng: Giải mã Hệ thống Số', 'mp4', '35.7 MB', '/document/Lectures/Ky_II/CEA201/test/Giải_mã_Hệ_thống_Số.mp4',
        lectureId, 'Tài liệu tóm tắt: Hệ thống số & Quy tắc chuyển đổi (CEA201)', 'pdf', '1.2 MB', '#'
      ]);

      // Seed 1 comment mẫu
      await db.query(`
        INSERT INTO lecture_comments (lecture_id, user_name, user_role, user_avatar, content)
        VALUES (?, ?, ?, ?, ?)
      `, [
        lectureId, 'Giảng viên CEA201', 'owner', 'GV', 'Chào mừng các bạn đến với chương Hệ thống số (Number Systems). Nếu có câu hỏi về chuyển đổi cơ số hoặc biểu diễn Hex, các bạn hãy để lại bình luận ở đây nhé!'
      ]);

      console.log('✅ Seeding completed successfully!');
    }

    // 4. Tạo bảng user_activity_daily (Đo lường người dùng hoạt động theo ngày)
    await db.query(`
      CREATE TABLE IF NOT EXISTS user_activity_daily (
        user_id INT NOT NULL,
        activity_date DATE NOT NULL,
        first_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        hits INT DEFAULT 1,
        PRIMARY KEY (user_id, activity_date),
        CONSTRAINT fk_user_act_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Kiểm tra và bổ sung cột last_login_at vào bảng users (nếu chưa có)
    const [userCols] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_login_at'
    `);
    if (userCols.length === 0) {
      await db.query('ALTER TABLE users ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL');
      console.log('✅ Added column users.last_login_at');
    }

    // 5.1. Kiểm tra và bổ sung cột background_url vào bảng users (ảnh nền cá nhân)
    const [userBgCols] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'background_url'
    `);
    if (userBgCols.length === 0) {
      await db.query('ALTER TABLE users ADD COLUMN background_url VARCHAR(500) NULL DEFAULT NULL');
      console.log('✅ Added column users.background_url');
    }

    // 6. Bảng community_reports (Báo cáo vi phạm nội dung cộng đồng)
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_reports (
        id INT AUTO_INCREMENT PRIMARY KEY,
        reporter_id INT NOT NULL,
        target_type ENUM('post','comment','discussion','reply') NOT NULL,
        target_id INT NOT NULL,
        reason ENUM('spam','harassment','inappropriate','misinformation','other') NOT NULL,
        note VARCHAR(500) NULL,
        status ENUM('open','dismissed','actioned') DEFAULT 'open',
        handled_by INT NULL,
        handled_at TIMESTAMP NULL DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_reporter_target (reporter_id, target_type, target_id),
        INDEX idx_rep_status (status),
        INDEX idx_rep_created_at (created_at),
        CONSTRAINT fk_rep_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_rep_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Bổ sung các cột is_hidden, hidden_by, hidden_at vào posts, comments, discussions, replies
    const tablesToHide = ['community_posts', 'community_comments', 'community_discussions', 'community_discussion_replies'];
    for (const tbl of tablesToHide) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'is_hidden'
      `, [tbl]);
      if (cols.length === 0) {
        await db.query(`ALTER TABLE ${tbl} ADD COLUMN is_hidden TINYINT(1) DEFAULT 0, ADD COLUMN hidden_by INT NULL, ADD COLUMN hidden_at TIMESTAMP NULL`);
        console.log(`✅ Added is_hidden columns to ${tbl}`);
      }
    }

    // 7.1. Bổ sung các cột video_source, youtube_id, thumbnail_url vào bảng lectures (nếu chưa có)
    const lectureColsToAdd = [
      { name: 'video_source', sql: "ALTER TABLE lectures ADD COLUMN video_source VARCHAR(20) NOT NULL DEFAULT 'file'" },
      { name: 'youtube_id', sql: "ALTER TABLE lectures ADD COLUMN youtube_id VARCHAR(16) NULL" },
      { name: 'thumbnail_url', sql: "ALTER TABLE lectures ADD COLUMN thumbnail_url VARCHAR(500) NULL" }
    ];
    for (const col of lectureColsToAdd) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lectures' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column lectures.${col.name}`);
      }
    }

    // 8. Bảng audit_logs (Nhật ký hành động quản trị hệ thống)
    await db.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        actor_id INT NULL,
        action VARCHAR(64) NOT NULL,
        target_type VARCHAR(64) NOT NULL,
        target_id INT NULL,
        details JSON NULL,
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_audit_actor (actor_id),
        INDEX idx_audit_action (action),
        INDEX idx_audit_created_at (created_at),
        CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Bảng site_settings (Cấu hình toàn hệ thống)
    await db.query(`
      CREATE TABLE IF NOT EXISTS site_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_by INT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Seed cài đặt mặc định nếu chưa có
    const defaultSettings = [
      ['website_name', '9.5 AI CLUB'],
      ['short_description', 'AI Learning Platform & Community for Students'],
      ['logo_url', '/assets/icon/cool_book_128.png'],
      ['favicon_url', '/assets/icon/favicon-32.png'],
      ['social_links', JSON.stringify({ facebook: '', discord: '', youtube: '', x: '', github: '' })],
      ['default_theme', 'system'],
      ['default_accent', 'blue'],
      ['allow_registration', 'true'],
      ['require_approval', 'true'],
      ['min_password_length', '6'],
      ['session_days', '1']
    ];

    for (const [key, val] of defaultSettings) {
      await db.query(
        'INSERT IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)',
        [key, val]
      );
    }

    // === NÂNG CẤP HỆ THỐNG THÔNG BÁO & GHIM BÀI (NOTIFICATION & PIN SYSTEM) ===
    // 1. Kiểm tra và bổ sung các cột is_pinned, pinned_at, pinned_by vào bảng community_posts
    const [checkPostPinned] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_posts' AND COLUMN_NAME = 'is_pinned'
    `);
    if (checkPostPinned.length === 0) {
      await db.query(`
        ALTER TABLE community_posts
        ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0,
        ADD COLUMN pinned_at TIMESTAMP NULL DEFAULT NULL,
        ADD COLUMN pinned_by INT NULL
      `);
      console.log('✅ Added columns is_pinned, pinned_at, pinned_by to community_posts');
    }

    // Kiểm tra và bổ sung FK fk_com_posts_pinned_by
    const [checkPostPinnedFk] = await db.query(`
      SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_posts' AND CONSTRAINT_NAME = 'fk_com_posts_pinned_by'
    `);
    if (checkPostPinnedFk.length === 0) {
      try {
        await db.query(`
          ALTER TABLE community_posts
          ADD CONSTRAINT fk_com_posts_pinned_by FOREIGN KEY (pinned_by) REFERENCES users(id) ON DELETE SET NULL
        `);
        console.log('✅ Added foreign key fk_com_posts_pinned_by');
      } catch (e) {
        console.warn('Notice fk_com_posts_pinned_by:', e.message);
      }
    }

    // Kiểm tra và bổ sung index (is_pinned, pinned_at) cho community_posts
    const [checkPostPinnedIdx] = await db.query(`
      SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_posts' AND INDEX_NAME = 'idx_com_posts_pinned'
    `);
    if (checkPostPinnedIdx.length === 0) {
      await db.query(`
        ALTER TABLE community_posts
        ADD INDEX idx_com_posts_pinned (is_pinned, pinned_at)
      `);
      console.log('✅ Added index idx_com_posts_pinned to community_posts');
    }

    // 2. Mở rộng ENUM type của bảng community_notifications thêm các loại 'post', 'lecture', 'resource', 'moderation'
    const [notifTypeCol] = await db.query(`
      SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND COLUMN_NAME = 'type'
    `);
    if (notifTypeCol.length > 0) {
      const typeStr = notifTypeCol[0].COLUMN_TYPE;
      if (!typeStr.includes("'lecture'") || !typeStr.includes("'resource'") || !typeStr.includes("'moderation'") || !typeStr.includes("'post'")) {
        await db.query(`
          ALTER TABLE community_notifications
          MODIFY COLUMN type ENUM('like', 'comment', 'reply', 'mention', 'group', 'post', 'lecture', 'resource', 'moderation') NOT NULL
        `);
        console.log("✅ Expanded community_notifications.type ENUM to include 'lecture', 'resource', 'moderation', 'post'");
      }
    }

    // 3. Kiểm tra và bổ sung các cột lecture_id, resource_id, meta vào bảng community_notifications
    const notifColsToAdd = [
      { name: 'lecture_id', sql: 'ALTER TABLE community_notifications ADD COLUMN lecture_id INT NULL' },
      { name: 'resource_id', sql: 'ALTER TABLE community_notifications ADD COLUMN resource_id INT NULL' },
      { name: 'meta', sql: 'ALTER TABLE community_notifications ADD COLUMN meta VARCHAR(255) NULL' }
    ];
    for (const col of notifColsToAdd) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column community_notifications.${col.name}`);
      }
    }

    // 4. Kiểm tra và bổ sung các khóa ngoại fk_com_notif_lecture, fk_com_notif_resource
    const notifFksToAdd = [
      {
        name: 'fk_com_notif_lecture',
        sql: 'ALTER TABLE community_notifications ADD CONSTRAINT fk_com_notif_lecture FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON DELETE CASCADE'
      },
      {
        name: 'fk_com_notif_resource',
        sql: 'ALTER TABLE community_notifications ADD CONSTRAINT fk_com_notif_resource FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE'
      }
    ];
    for (const fk of notifFksToAdd) {
      const [fks] = await db.query(`
        SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND CONSTRAINT_NAME = ?
      `, [fk.name]);
      if (fks.length === 0) {
        await db.query(fk.sql);
        console.log(`✅ Added foreign key ${fk.name}`);
      }
    }

    // 5. Kiểm tra và bổ sung các chỉ mục cho community_notifications
    const notifIndexesToAdd = [
      { name: 'idx_com_notif_user_created', sql: 'ALTER TABLE community_notifications ADD INDEX idx_com_notif_user_created (user_id, created_at)' },
      { name: 'idx_com_notif_lecture', sql: 'ALTER TABLE community_notifications ADD INDEX idx_com_notif_lecture (lecture_id)' },
      { name: 'idx_com_notif_resource', sql: 'ALTER TABLE community_notifications ADD INDEX idx_com_notif_resource (resource_id)' }
    ];
    for (const idx of notifIndexesToAdd) {
      const [indexes] = await db.query(`
        SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND INDEX_NAME = ?
      `, [idx.name]);
      if (indexes.length === 0) {
        await db.query(idx.sql);
        console.log(`✅ Added index ${idx.name} to community_notifications`);
      }
    }

    // 6. Bảng password_reset_otps (Mã OTP quên mật khẩu gửi qua email)
    await db.query(`
      CREATE TABLE IF NOT EXISTS password_reset_otps (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        email VARCHAR(255) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_reset_otp_email_created (email, created_at),
        INDEX idx_reset_otp_user (user_id),
        CONSTRAINT fk_reset_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6b. Bảng registration_otps (Phiên đăng ký tạm & mã OTP xác minh email)
    await db.query(`
      CREATE TABLE IF NOT EXISTS registration_otps (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        full_name VARCHAR(100) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        last_sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_reg_otp_expires (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6b2. Bảng user_action_otps (Mã OTP xác nhận thao tác bảo mật cho tài khoản đã đăng nhập, VD: change_password)
    await db.query(`
      CREATE TABLE IF NOT EXISTS user_action_otps (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        email VARCHAR(255) NOT NULL,
        purpose VARCHAR(40) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user_action_otp_lookup (user_id, purpose, used_at, created_at),
        INDEX idx_user_action_otp_expires (expires_at),
        CONSTRAINT fk_user_action_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6c. Mở rộng cột users.username lên VARCHAR(255) và bổ sung users.email_verified_at (idempotent)
    const [usernameCol] = await db.query(`
      SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'username'
    `);
    if (usernameCol.length > 0 && Number(usernameCol[0].CHARACTER_MAXIMUM_LENGTH) < 255) {
      await db.query('ALTER TABLE users MODIFY COLUMN username VARCHAR(255) NOT NULL');
      console.log('✅ Expanded users.username to VARCHAR(255)');
    }

    const [emailVerifiedCol] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified_at'
    `);
    if (emailVerifiedCol.length === 0) {
      await db.query('ALTER TABLE users ADD COLUMN email_verified_at DATETIME NULL DEFAULT NULL');
      console.log('✅ Added column users.email_verified_at');
    }

    // 6d. Admin-Provisioned Accounts: cho phép users.password_hash NULL, thêm password_set và email_verified (idempotent)
    const [pwdHashCol] = await db.query(`
      SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_hash'
    `);
    if (pwdHashCol.length > 0 && String(pwdHashCol[0].IS_NULLABLE).toUpperCase() === 'NO') {
      await db.query('ALTER TABLE users MODIFY COLUMN password_hash VARCHAR(255) NULL DEFAULT NULL');
      console.log('✅ Updated users.password_hash to allow NULL');
    }

    const [pwdSetCol] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_set'
    `);
    if (pwdSetCol.length === 0) {
      await db.query('ALTER TABLE users ADD COLUMN password_set TINYINT(1) NOT NULL DEFAULT 1');
      await db.query('UPDATE users SET password_set = CASE WHEN password_hash IS NULL OR password_hash = "" THEN 0 ELSE 1 END');
      console.log('✅ Added column users.password_set');
    }

    const [emailVerifiedFlagCol] = await db.query(`
      SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified'
    `);
    if (emailVerifiedFlagCol.length === 0) {
      await db.query('ALTER TABLE users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0');
      await db.query("UPDATE users SET email_verified = 1 WHERE email_verified_at IS NOT NULL OR status = 'active'");
      console.log('✅ Added column users.email_verified');
    }

    // === HỆ THỐNG COMMENT & FEEDBACK CENTER ===
    // 7. Mở rộng ENUM cột users.role thêm vai trò 'developer'
    const [roleCol] = await db.query(`
      SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'
    `);
    if (roleCol.length > 0 && !roleCol[0].COLUMN_TYPE.includes("'developer'")) {
      await db.query(`
        ALTER TABLE users
        MODIFY COLUMN role ENUM('owner', 'admin', 'staff', 'developer', 'member') DEFAULT 'member'
      `);
      console.log("✅ Expanded users.role ENUM to include 'developer'");
    }

    // 8. Bảng study_comments (Bình luận & thảo luận theo từng câu hỏi Study Mode)
    await db.query(`
      CREATE TABLE IF NOT EXISTS study_comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        subject_id INT NULL,
        lecture_id INT NULL,
        chapter_id VARCHAR(100) NULL,
        quiz_id INT NOT NULL,
        question_id VARCHAR(64) NOT NULL,
        question_number INT NULL,
        parent_comment_id INT NULL,
        root_comment_id INT NULL,
        content TEXT NOT NULL,
        context_mode VARCHAR(30) NOT NULL DEFAULT 'study',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at TIMESTAMP NULL DEFAULT NULL,
        INDEX idx_study_comments_ctx (quiz_id, question_id, deleted_at, created_at),
        INDEX idx_study_comments_parent (parent_comment_id),
        INDEX idx_study_comments_root (root_comment_id),
        INDEX idx_study_comments_user (user_id),
        CONSTRAINT fk_study_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_study_comments_parent FOREIGN KEY (parent_comment_id) REFERENCES study_comments(id) ON DELETE CASCADE,
        CONSTRAINT fk_study_comments_root FOREIGN KEY (root_comment_id) REFERENCES study_comments(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Bảng study_comment_tags (Hashtag chuẩn hóa gắn cho từng bình luận)
    await db.query(`
      CREATE TABLE IF NOT EXISTS study_comment_tags (
        id INT AUTO_INCREMENT PRIMARY KEY,
        comment_id INT NOT NULL,
        tag_name ENUM('report', 'question', 'typo', 'suggestion', 'bug', 'praise') NOT NULL,
        UNIQUE KEY uq_study_comment_tag (comment_id, tag_name),
        INDEX idx_study_tag_name (tag_name),
        CONSTRAINT fk_study_tag_comment FOREIGN KEY (comment_id) REFERENCES study_comments(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Bảng study_comment_likes (Lượt thích bình luận - chống thích trùng bằng UNIQUE)
    await db.query(`
      CREATE TABLE IF NOT EXISTS study_comment_likes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        comment_id INT NOT NULL,
        user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_study_comment_like (comment_id, user_id),
        INDEX idx_study_like_user (user_id),
        CONSTRAINT fk_study_like_comment FOREIGN KEY (comment_id) REFERENCES study_comments(id) ON DELETE CASCADE,
        CONSTRAINT fk_study_like_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Bảng feedback_issues (Trung tâm theo dõi báo lỗi & phản hồi)
    await db.query(`
      CREATE TABLE IF NOT EXISTS feedback_issues (
        id INT AUTO_INCREMENT PRIMARY KEY,
        source_comment_id INT NULL,
        reporter_id INT NOT NULL,
        assigned_to INT NULL,
        subject_id INT NULL,
        subject_name VARCHAR(150) NULL,
        lecture_id INT NULL,
        chapter_id VARCHAR(100) NULL,
        chapter_name VARCHAR(255) NULL,
        quiz_id INT NULL,
        quiz_title VARCHAR(255) NULL,
        question_id VARCHAR(64) NULL,
        question_number INT NULL,
        question_excerpt TEXT NULL,
        source_url VARCHAR(500) NULL,
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        issue_type ENUM('report', 'bug', 'typo', 'suggestion') NOT NULL DEFAULT 'report',
        priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
        status ENUM('open', 'reviewing', 'in_progress', 'resolved', 'closed', 'rejected', 'duplicate') NOT NULL DEFAULT 'open',
        resolution_note TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        resolved_at TIMESTAMP NULL DEFAULT NULL,
        closed_at TIMESTAMP NULL DEFAULT NULL,
        UNIQUE KEY uq_feedback_source_comment (source_comment_id),
        INDEX idx_feedback_status (status),
        INDEX idx_feedback_type (issue_type),
        INDEX idx_feedback_priority (priority),
        INDEX idx_feedback_assignee (assigned_to),
        INDEX idx_feedback_reporter (reporter_id),
        INDEX idx_feedback_context (quiz_id, question_id),
        INDEX idx_feedback_created (created_at),
        CONSTRAINT fk_feedback_source_comment FOREIGN KEY (source_comment_id) REFERENCES study_comments(id) ON DELETE SET NULL,
        CONSTRAINT fk_feedback_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_feedback_assignee FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Bảng feedback_issue_messages (Hội thoại công khai & ghi chú nội bộ trên issue)
    await db.query(`
      CREATE TABLE IF NOT EXISTS feedback_issue_messages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        issue_id INT NOT NULL,
        user_id INT NOT NULL,
        content TEXT NOT NULL,
        is_internal TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_issue_msg_issue_created (issue_id, created_at),
        INDEX idx_issue_msg_internal (issue_id, is_internal),
        CONSTRAINT fk_issue_msg_issue FOREIGN KEY (issue_id) REFERENCES feedback_issues(id) ON DELETE CASCADE,
        CONSTRAINT fk_issue_msg_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Bảng feedback_issue_activity_logs (Lịch sử trạng thái, phân công, ưu tiên)
    await db.query(`
      CREATE TABLE IF NOT EXISTS feedback_issue_activity_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        issue_id INT NOT NULL,
        actor_id INT NOT NULL,
        action VARCHAR(64) NOT NULL,
        old_value VARCHAR(255) NULL,
        new_value VARCHAR(255) NULL,
        note VARCHAR(500) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_issue_act_issue_created (issue_id, created_at),
        CONSTRAINT fk_issue_act_issue FOREIGN KEY (issue_id) REFERENCES feedback_issues(id) ON DELETE CASCADE,
        CONSTRAINT fk_issue_act_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. Mở rộng bảng community_notifications cho sự kiện Feedback & Study Comments
    const [notifTypeCheck] = await db.query(`
      SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND COLUMN_NAME = 'type'
    `);
    if (notifTypeCheck.length > 0 && !notifTypeCheck[0].COLUMN_TYPE.includes("'feedback_new'")) {
      await db.query(`
        ALTER TABLE community_notifications
        MODIFY COLUMN type ENUM(
          'like', 'comment', 'reply', 'mention', 'group', 'post', 'lecture', 'resource', 'moderation',
          'feedback_new', 'feedback_assigned', 'feedback_status', 'feedback_reply', 'feedback_resolved',
          'feedback_rejected', 'feedback_critical', 'study_reply', 'study_like'
        ) NOT NULL
      `);
      console.log('✅ Expanded community_notifications.type ENUM for Feedback Center');
    }

    const feedbackNotifCols = [
      { name: 'issue_id', sql: 'ALTER TABLE community_notifications ADD COLUMN issue_id INT NULL' },
      { name: 'link_url', sql: 'ALTER TABLE community_notifications ADD COLUMN link_url VARCHAR(500) NULL' }
    ];
    for (const col of feedbackNotifCols) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column community_notifications.${col.name}`);
      }
    }

    const [issueFkCheck] = await db.query(`
      SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND CONSTRAINT_NAME = 'fk_com_notif_issue'
    `);
    if (issueFkCheck.length === 0) {
      await db.query(`
        ALTER TABLE community_notifications
        ADD CONSTRAINT fk_com_notif_issue FOREIGN KEY (issue_id) REFERENCES feedback_issues(id) ON DELETE CASCADE
      `);
      console.log('✅ Added foreign key fk_com_notif_issue');
    }

    const [issueIdxCheck] = await db.query(`
      SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND INDEX_NAME = 'idx_com_notif_issue'
    `);
    if (issueIdxCheck.length === 0) {
      await db.query('ALTER TABLE community_notifications ADD INDEX idx_com_notif_issue (issue_id)');
      console.log('✅ Added index idx_com_notif_issue to community_notifications');
    }

    // 15. Seed cấu hình phân quyền mặc định cho Feedback Center
    const feedbackDefaultSettings = [
      ['developer_can_reply_students', 'true'],
      ['developer_can_view_unassigned_bugs', 'false'],
      ['developer_can_resolve_issues', 'true'],
      ['staff_can_resolve_issues', 'true'],
      ['owner_notify_critical', 'true']
    ];
    for (const [key, val] of feedbackDefaultSettings) {
      await db.query(
        'INSERT IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)',
        [key, val]
      );
    }

    // 15b. Bổ sung cột theo dõi người xử lý báo cáo (Resolution Tracking) cho feedback_issues (idempotent)
    const feedbackResCols = [
      { name: 'resolved_by', sql: 'ALTER TABLE feedback_issues ADD COLUMN resolved_by INT NULL DEFAULT NULL AFTER resolution_note' },
      { name: 'resolver_name', sql: 'ALTER TABLE feedback_issues ADD COLUMN resolver_name VARCHAR(150) NULL DEFAULT NULL AFTER resolved_by' },
      { name: 'resolver_role', sql: 'ALTER TABLE feedback_issues ADD COLUMN resolver_role VARCHAR(30) NULL DEFAULT NULL AFTER resolver_name' }
    ];
    for (const col of feedbackResCols) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'feedback_issues' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column feedback_issues.${col.name}`);
      }
    }

    const [resByFkCheck] = await db.query(`
      SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'feedback_issues' AND CONSTRAINT_NAME = 'fk_feedback_resolved_by'
    `);
    if (resByFkCheck.length === 0) {
      await db.query(`
        ALTER TABLE feedback_issues
        ADD CONSTRAINT fk_feedback_resolved_by FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
      `);
      console.log('✅ Added foreign key fk_feedback_resolved_by');
    }

    const feedbackResIndexes = [
      { name: 'idx_feedback_resolved_by', sql: 'ALTER TABLE feedback_issues ADD INDEX idx_feedback_resolved_by (resolved_by)' },
      { name: 'idx_feedback_resolver_role', sql: 'ALTER TABLE feedback_issues ADD INDEX idx_feedback_resolver_role (resolver_role)' }
    ];
    for (const idx of feedbackResIndexes) {
      const [indexes] = await db.query(`
        SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'feedback_issues' AND INDEX_NAME = ?
      `, [idx.name]);
      if (indexes.length === 0) {
        await db.query(idx.sql);
        console.log(`✅ Added index ${idx.name} to feedback_issues`);
      }
    }

    // 15c. Mở rộng cột community_notifications.meta sang TEXT để lưu đầy đủ nội dung thông báo báo cáo & xử lý
    const [notifMetaCol] = await db.query(`
      SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_notifications' AND COLUMN_NAME = 'meta'
    `);
    if (notifMetaCol.length > 0 && notifMetaCol[0].DATA_TYPE !== 'text') {
      await db.query('ALTER TABLE community_notifications MODIFY COLUMN meta TEXT NULL');
      console.log('✅ Expanded community_notifications.meta to TEXT');
    }

    // 16. Bổ sung các cột thông tin khóa tài khoản (Ban/Unban) vào bảng users (idempotent)
    const userBanCols = [
      { name: 'ban_reason', sql: 'ALTER TABLE users ADD COLUMN ban_reason VARCHAR(500) NULL DEFAULT NULL' },
      { name: 'banned_at', sql: 'ALTER TABLE users ADD COLUMN banned_at DATETIME NULL DEFAULT NULL' },
      { name: 'banned_by', sql: 'ALTER TABLE users ADD COLUMN banned_by INT NULL DEFAULT NULL' }
    ];
    for (const col of userBanCols) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column users.${col.name}`);
      }
    }

    // 17. Bổ sung cột ghi chú & hành động xử lý cho bảng community_reports (idempotent)
    const modReportCols = [
      { name: 'resolution_note', sql: 'ALTER TABLE community_reports ADD COLUMN resolution_note TEXT NULL DEFAULT NULL' },
      { name: 'resolution_action', sql: 'ALTER TABLE community_reports ADD COLUMN resolution_action VARCHAR(50) NULL DEFAULT NULL' }
    ];
    for (const col of modReportCols) {
      const [cols] = await db.query(`
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'community_reports' AND COLUMN_NAME = ?
      `, [col.name]);
      if (cols.length === 0) {
        await db.query(col.sql);
        console.log(`✅ Added column community_reports.${col.name}`);
      }
    }

    // 18. Bảng practice_question_overrides (Lưu các bản chỉnh sửa câu hỏi Practice từ Staff/Admin/Owner)
    await db.query(`
      CREATE TABLE IF NOT EXISTS practice_question_overrides (
        id INT AUTO_INCREMENT PRIMARY KEY,
        quiz_key VARCHAR(120) NOT NULL,
        question_key VARCHAR(120) NOT NULL,
        question_text LONGTEXT NOT NULL,
        question_type ENUM('single', 'multiple') NOT NULL DEFAULT 'single',
        options_json LONGTEXT NOT NULL,
        correct_answers_json TEXT NOT NULL,
        explanation LONGTEXT NULL,
        updated_by INT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_practice_override (quiz_key, question_key),
        INDEX idx_practice_override_quiz (quiz_key),
        INDEX idx_practice_override_updated_by (updated_by),
        CONSTRAINT fk_practice_override_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 18.1. Allow NULL + ON DELETE SET NULL on historical reference columns (audit_logs.actor_id, community_groups.created_by)
    const nullableFkMigrations = [
      { table: 'audit_logs', column: 'actor_id', fkName: 'fk_audit_actor' },
      { table: 'community_groups', column: 'created_by', fkName: 'fk_com_groups_creator' }
    ];
    for (const mig of nullableFkMigrations) {
      const [colRows] = await db.query(`
        SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
      `, [mig.table, mig.column]);
      const [rcRows] = await db.query(`
        SELECT DELETE_RULE FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?
      `, [mig.table, mig.fkName]);

      const needsNull = colRows.length > 0 && colRows[0].IS_NULLABLE === 'NO';
      const hasFk = rcRows.length > 0;
      const needsFkUpdate = hasFk && rcRows[0].DELETE_RULE !== 'SET NULL';

      if (needsNull || needsFkUpdate) {
        try {
          if (hasFk) {
            await db.query(`ALTER TABLE ${mig.table} DROP FOREIGN KEY ${mig.fkName}`);
          }
          if (needsNull) {
            await db.query(`ALTER TABLE ${mig.table} MODIFY COLUMN ${mig.column} INT NULL`);
          }
          await db.query(`
            ALTER TABLE ${mig.table}
            ADD CONSTRAINT ${mig.fkName} FOREIGN KEY (${mig.column}) REFERENCES users(id) ON DELETE SET NULL
          `);
          console.log(`✅ Updated ${mig.table}.${mig.column} to NULL with ON DELETE SET NULL`);
        } catch (migErr) {
          console.warn(`Notice migrating ${mig.table}.${mig.column}:`, migErr.message);
        }
      }
    }

    // 19. Đồng bộ toàn bộ 9 môn học chuẩn & các môn phát sinh từ quizzes-index.json vào bảng courses
    await syncCoursesFromQuizzesAndPresets();

    // 20. Bảng cho hệ thống học theo chương (Chapter-based Learning): chương, chủ đề, module, nội dung
    await ensureChapterLearningSchema(db);

    console.log('🎉 Database tables initialized and ready.');
  } catch (err) {
    console.error('⚠️ Database init error (will fallback to JSON if needed):', err.message);
  }
}

/**
 * Hàm idempotent đồng bộ toàn bộ môn học từ CANONICAL_SUBJECTS + backend/data/quizzes-index.json
 * vào bảng MySQL `courses` (Single Source of Truth).
 * - Tự động INSERT môn chưa có.
 * - Chuẩn hóa icon legacy ('subject1-icon'..'subject9-icon') & sửa icon mặc định bị lệch (VD: DBI202).
 * - Cập nhật các cặp gradient chói cũ sang bảng màu pastel chuẩn (giữ nguyên màu Admin tùy chỉnh sau này).
 */
async function syncCoursesFromQuizzesAndPresets() {
  const quizzesIndex = readQuizzesIndexFresh();

  // 1. Gom tất cả mã môn từ CANONICAL_SUBJECTS + quizzes-index.json
  const desiredByCode = new Map();

  for (const s of CANONICAL_SUBJECTS) {
    const ck = normalizeSubjectCode(s.code);
    desiredByCode.set(ck, Object.assign({}, s));
  }

  const subjectMetaById = new Map();
  for (const ps of quizzesIndex.subjects || []) {
    if (!ps) continue;
    if (ps.id !== undefined && ps.id !== null) subjectMetaById.set(Number(ps.id), ps);
    const rawCode = String(ps.code || ps.title || '').trim();
    const ck = normalizeSubjectCode(rawCode);
    if (!ck || desiredByCode.has(ck)) continue;
    desiredByCode.set(ck, {
      code: rawCode,
      name: rawCode,
      title: String(ps.name || rawCode).trim(),
      term: 'Term 2',
      description: '',
      icon: normalizeIconKey(ps.icon, rawCode),
      gradient_from: '#dbeafe',
      gradient_to: '#bfdbfe',
      status: 'active'
    });
  }

  for (const q of quizzesIndex.quizzes || []) {
    if (!q) continue;
    const subMeta = q.subjectId !== undefined && q.subjectId !== null ? subjectMetaById.get(Number(q.subjectId)) : null;
    const rawCode = String(q.subjectCode || (subMeta && (subMeta.code || subMeta.title)) || '').trim();
    const ck = normalizeSubjectCode(rawCode);
    if (!ck || desiredByCode.has(ck)) continue;
    desiredByCode.set(ck, {
      code: rawCode,
      name: rawCode,
      title: String(q.subjectName || (subMeta && subMeta.name) || rawCode).trim(),
      term: 'Term 2',
      description: '',
      icon: normalizeIconKey(q.icon || (subMeta && subMeta.icon), rawCode),
      gradient_from: '#dbeafe',
      gradient_to: '#bfdbfe',
      status: 'active'
    });
  }

  // 2. Lấy toàn bộ bản ghi hiện có trong MySQL courses
  const [existingRows] = await db.query(
    'SELECT id, code, name, title, term, description, icon, gradient_from, gradient_to, status FROM courses'
  );
  const existingByCode = new Map();
  for (const row of existingRows) {
    const ck = normalizeSubjectCode(row.code || row.name);
    if (ck) existingByCode.set(ck, row);
  }

  let inserted = 0;
  let updated = 0;

  const LEGACY_CANONICAL_TITLES = {
    CEA201: new Set(['computer architecture']),
    DBI202: new Set(['database']),
    JPD113: new Set(['elementary japanese 1- a1.1']),
    AIG202C: new Set(['artificial intelligence foundation ibm'])
  };

  for (const [ck, spec] of desiredByCode.entries()) {
    const existing = existingByCode.get(ck);

    if (!existing) {
      await db.query(
        `INSERT INTO courses (code, name, title, term, description, icon, gradient_from, gradient_to, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          spec.code,
          spec.name || spec.code,
          spec.title || spec.code,
          normalizeTermLabel(spec.term, 'Term 2'),
          spec.description || '',
          spec.icon || 'book',
          spec.gradient_from || '#dbeafe',
          spec.gradient_to || '#bfdbfe',
          spec.status || 'active'
        ]
      );
      inserted++;
    } else {
      const canonical = getCanonicalSubject(ck);
      const rawIcon = String(existing.icon || '').trim();
      const setClauses = [];
      const params = [];

      // Normalize icon if missing, legacy 'subjectN-icon', or stuck on default 'subject1-icon'
      let nextIcon = rawIcon;
      if (!rawIcon) {
        nextIcon = canonical ? canonical.icon : spec.icon || 'book';
      } else if (LEGACY_ICON_MAP[rawIcon]) {
        if (rawIcon === 'subject1-icon' && canonical && canonical.icon !== 'chip') {
          nextIcon = canonical.icon;
        } else {
          nextIcon = LEGACY_ICON_MAP[rawIcon];
        }
      } else if (!ICON_PRESETS[rawIcon]) {
        nextIcon = canonical ? canonical.icon : 'book';
      }

      if (nextIcon !== rawIcon) {
        setClauses.push('icon = ?');
        params.push(nextIcon);
      }

      // Normalize legacy bright gradients to standard pastel palette
      const curFrom = String(existing.gradient_from || '').trim();
      const curTo = String(existing.gradient_to || '').trim();
      if ((!curFrom || !curTo || isLegacyBrightGradient(curFrom, curTo)) && canonical) {
        if (curFrom.toLowerCase() !== canonical.gradient_from.toLowerCase() || curTo.toLowerCase() !== canonical.gradient_to.toLowerCase()) {
          setClauses.push('gradient_from = ?', 'gradient_to = ?');
          params.push(canonical.gradient_from, canonical.gradient_to);
        }
      }

      // Normalize term labels: Kỳ I..IX -> Term 1..9
      const curTerm = String(existing.term || '').trim();
      const nextTerm = normalizeTermLabel(curTerm, canonical ? canonical.term : 'Term 2');
      if (nextTerm !== curTerm) {
        setClauses.push('term = ?');
        params.push(nextTerm);
      }

      // Normalize canonical English title & description if still Vietnamese or legacy short title
      if (canonical) {
        const curTitle = String(existing.title || '').trim();
        const legacyTitles = LEGACY_CANONICAL_TITLES[ck];
        if (!curTitle || hasVietnameseDiacritics(curTitle) || (legacyTitles && legacyTitles.has(curTitle.toLowerCase()))) {
          if (curTitle !== canonical.title) {
            setClauses.push('title = ?');
            params.push(canonical.title);
          }
        }

        const curDesc = String(existing.description || '').trim();
        if (!curDesc || hasVietnameseDiacritics(curDesc)) {
          if (curDesc !== canonical.description) {
            setClauses.push('description = ?');
            params.push(canonical.description);
          }
        }
      }

      if (setClauses.length > 0) {
        params.push(existing.id);
        await db.query(`UPDATE courses SET ${setClauses.join(', ')} WHERE id = ?`, params);
        updated++;
      }
    }
  }

  // Also migrate any custom non-canonical course whose term is still 'Kỳ I..IX'
  for (const row of existingRows) {
    const ck = normalizeSubjectCode(row.code || row.name);
    if (desiredByCode.has(ck)) continue;
    const curTerm = String(row.term || '').trim();
    const nextTerm = normalizeTermLabel(curTerm, 'Term 2');
    if (nextTerm !== curTerm) {
      await db.query('UPDATE courses SET term = ? WHERE id = ?', [nextTerm, row.id]);
      updated++;
    }
  }

  const [countRows] = await db.query('SELECT COUNT(*) AS total FROM courses');
  const total = Number(countRows[0] && countRows[0].total) || 0;
  if (inserted > 0 || updated > 0) {
    console.log(`🔄 Synced courses table: +${inserted} inserted, ${updated} normalized (total: ${total}).`);
  }
  return { inserted, updated, total };
}

module.exports = { initDatabase, syncCoursesFromQuizzesAndPresets };
