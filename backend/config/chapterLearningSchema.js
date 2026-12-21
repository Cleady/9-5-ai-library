/**
 * backend/config/chapterLearningSchema.js
 * Chapter-based Learning Engine — database schema (idempotent).
 *
 * Data model: Subject (courses) → Chapter → Topic → Item
 *  - subject_learning_profiles : per-subject switch + overview (objectives, prerequisites, exam info)
 *  - subject_chapters          : chapters of a subject, ordered by syllabus
 *  - chapter_topics            : topics inside a chapter (used for theory TOC & linking)
 *  - chapter_modules           : which modules a chapter shows, in which order (enable/disable per chapter)
 *  - chapter_items             : one generic table for every content type (theory, video, vocabulary,
 *                                formula, mistake, example, ...). Type-specific fields live in `payload` (JSON),
 *                                shared fields (source, licence, owner, reviewer, status, version) are columns.
 *  - chapter_quiz_map          : links a chapter to existing practice quizzes (backend/data/quizzes-index.json)
 *  - chapter_resource_map      : links a chapter to documents in `resources` (Resources filter by chapter)
 *  - chapter_progress          : per-user learning progress (modules visited, last module) — Phase 4
 *  - chapter_test_attempts     : per-user Chapter Test results — Phase 4
 *
 * Content status workflow: draft → pending_review → approved → published → archived.
 * Only `published` rows are visible to members.
 */

const CONTENT_STATUSES = ['draft', 'pending_review', 'approved', 'published', 'archived'];
const STATUS_ENUM_SQL = CONTENT_STATUSES.map((s) => `'${s}'`).join(', ');

async function ensureChapterLearningSchema(db) {
  // 1. Subject-level profile & feature switch
  await db.query(`
    CREATE TABLE IF NOT EXISTS subject_learning_profiles (
      course_id INT NOT NULL PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      overview_md LONGTEXT NULL,
      objectives_json TEXT NULL,
      prerequisites_json TEXT NULL,
      exam_info_md LONGTEXT NULL,
      exam_info_verified TINYINT(1) NOT NULL DEFAULT 0,
      updated_by INT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_slp_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      CONSTRAINT fk_slp_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 2. Chapters
  await db.query(`
    CREATE TABLE IF NOT EXISTS subject_chapters (
      id INT AUTO_INCREMENT PRIMARY KEY,
      course_id INT NOT NULL,
      code VARCHAR(40) NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      title_en VARCHAR(255) NOT NULL,
      title_vi VARCHAR(255) NOT NULL DEFAULT '',
      summary TEXT NULL,
      objectives_json TEXT NULL,
      status ENUM(${STATUS_ENUM_SQL}) NOT NULL DEFAULT 'draft',
      created_by INT NULL,
      reviewed_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_subject_chapter_code (code),
      INDEX idx_subject_chapters_course (course_id, sort_order),
      CONSTRAINT fk_sc_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      CONSTRAINT fk_sc_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_sc_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 3. Topics
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_topics (
      id INT AUTO_INCREMENT PRIMARY KEY,
      chapter_id INT NOT NULL,
      slug VARCHAR(80) NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      title_en VARCHAR(255) NOT NULL,
      title_vi VARCHAR(255) NOT NULL DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_chapter_topic_slug (chapter_id, slug),
      INDEX idx_chapter_topics_order (chapter_id, sort_order),
      CONSTRAINT fk_ct_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 4. Module configuration per chapter
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_modules (
      chapter_id INT NOT NULL,
      module_type VARCHAR(40) NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (chapter_id, module_type),
      CONSTRAINT fk_cm_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 5. Generic content items
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_items (
      id INT AUTO_INCREMENT PRIMARY KEY,
      chapter_id INT NOT NULL,
      topic_id INT NULL,
      item_type VARCHAR(40) NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      payload LONGTEXT NOT NULL,
      source_type ENUM('club', 'external', 'licensed') NOT NULL DEFAULT 'club',
      source_url VARCHAR(1000) NULL,
      author_or_channel VARCHAR(255) NULL,
      license_note VARCHAR(500) NULL,
      status ENUM(${STATUS_ENUM_SQL}) NOT NULL DEFAULT 'draft',
      version INT NOT NULL DEFAULT 1,
      owner_id INT NULL,
      reviewer_id INT NULL,
      reviewed_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_chapter_items_lookup (chapter_id, item_type, status, sort_order),
      INDEX idx_chapter_items_topic (topic_id),
      CONSTRAINT fk_ci_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE,
      CONSTRAINT fk_ci_topic FOREIGN KEY (topic_id) REFERENCES chapter_topics(id) ON DELETE SET NULL,
      CONSTRAINT fk_ci_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_ci_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // 6. Chapter ↔ existing practice quizzes
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_quiz_map (
      chapter_id INT NOT NULL,
      quiz_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      PRIMARY KEY (chapter_id, quiz_id),
      INDEX idx_cqm_quiz (quiz_id),
      CONSTRAINT fk_cqm_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await ensureChapterLearningPhase4Schema(db);
}

async function columnExists(db, table, column) {
  const [rows] = await db.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
    [table, column]
  );
  return rows.length > 0;
}

async function ensureChapterLearningPhase4Schema(db) {
  // Which default module set new chapters of a subject get (math / csi / pfp) — Phase 5
  if (!(await columnExists(db, 'subject_learning_profiles', 'module_preset'))) {
    await db.query("ALTER TABLE subject_learning_profiles ADD COLUMN module_preset VARCHAR(20) NOT NULL DEFAULT 'math' AFTER enabled");
  }

  // Module settings (e.g. Chapter Test: question count, time limit, pass mark)
  if (!(await columnExists(db, 'chapter_modules', 'settings_json'))) {
    await db.query('ALTER TABLE chapter_modules ADD COLUMN settings_json TEXT NULL AFTER enabled');
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_resource_map (
      chapter_id INT NOT NULL,
      resource_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 1,
      PRIMARY KEY (chapter_id, resource_id),
      INDEX idx_crm_resource (resource_id),
      CONSTRAINT fk_crm_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_progress (
      user_id INT NOT NULL,
      chapter_id INT NOT NULL,
      modules_json TEXT NULL,
      last_module VARCHAR(40) NULL,
      first_visited_at DATETIME NULL,
      last_visited_at DATETIME NULL,
      PRIMARY KEY (user_id, chapter_id),
      INDEX idx_cp_chapter (chapter_id),
      CONSTRAINT fk_cp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_cp_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_test_attempts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      chapter_id INT NOT NULL,
      total_questions INT NOT NULL,
      correct_count INT NOT NULL,
      score_percent DECIMAL(5,2) NOT NULL,
      pass_percent INT NOT NULL,
      passed TINYINT(1) NOT NULL DEFAULT 0,
      duration_sec INT NOT NULL DEFAULT 0,
      breakdown_json TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cta_user_chapter (user_id, chapter_id, created_at),
      CONSTRAINT fk_cta_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_cta_chapter FOREIGN KEY (chapter_id) REFERENCES subject_chapters(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

module.exports = { ensureChapterLearningSchema, ensureChapterLearningPhase4Schema, CONTENT_STATUSES };
