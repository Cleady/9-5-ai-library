const db = require('../config/db');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { extractYouTubeId, canonicalWatchUrl, thumbnailUrl } = require('../utils/youtube');
const {
  normalizeSubjectCode,
  normalizeIconKey,
  resolveDefaultVisual,
  readQuizzesIndexFresh
} = require('../config/subjectPresets');
const { syncCoursesFromQuizzesAndPresets } = require('../config/initDb');

const ALLOWED_COURSE_STATUSES = new Set(['active', 'draft', 'hidden']);

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildQuizStatsByCode() {
  const idx = readQuizzesIndexFresh();
  const subById = new Map();
  const map = new Map();

  for (const s of idx.subjects || []) {
    if (!s) continue;
    if (s.id !== undefined && s.id !== null) subById.set(Number(s.id), s);
    const ck = normalizeSubjectCode(s.code || s.title);
    if (ck && !map.has(ck)) {
      map.set(ck, { practiceSubjectId: Number(s.id) || null, quizCount: 0, questionCount: 0 });
    }
  }

  for (const q of idx.quizzes || []) {
    if (!q) continue;
    const sub = q.subjectId !== undefined && q.subjectId !== null ? subById.get(Number(q.subjectId)) : null;
    const ck = normalizeSubjectCode(q.subjectCode || (sub && (sub.code || sub.title)));
    if (!ck) continue;
    if (!map.has(ck)) {
      map.set(ck, { practiceSubjectId: Number(q.subjectId || (sub && sub.id)) || null, quizCount: 0, questionCount: 0 });
    }
    const entry = map.get(ck);
    entry.quizCount += 1;
    entry.questionCount += Math.max(0, Number(q.questionCount) || 0);
  }
  return map;
}

function getVideoDurationSeconds(filePath) {
  return new Promise((resolve) => {
    execFile('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath
    ], (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const dur = parseFloat(stdout.trim());
      resolve(isNaN(dur) ? null : dur);
    });
  });
}

function formatDuration(sec) {
  if (!sec || isNaN(sec)) return null;
  const totalSec = Math.round(sec);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m > 0 && s > 0) return `${m} min ${s < 10 ? '0' + s : s} sec`;
  if (m > 0) return `${m} min`;
  return `${s} sec`;
}

// 1. LẤY TẤT CẢ MÔN HỌC (COURSES / SUBJECTS) — Single Source of Truth từ MySQL kèm thống kê liên kết
exports.getAllCourses = async (req, res) => {
  try {
    const isPrivileged = Boolean(req.user && ['owner', 'admin', 'staff'].includes(String(req.user.role || '').toLowerCase()));
    const includeAll = isPrivileged && (req.query.includeAll === '1' || req.query.includeAll === 'true');

    const whereClause = includeAll ? '' : "WHERE LOWER(COALESCE(c.status, 'active')) = 'active'";
    const lectureJoinCond = includeAll
      ? 'c.id = l.course_id'
      : "c.id = l.course_id AND LOWER(COALESCE(l.status, 'active')) NOT IN ('draft', 'hidden', 'unpublished', 'deleted', 'archived')";

    const [[courses], [resourcesRows]] = await Promise.all([
      db.query(`
        SELECT c.*, COUNT(DISTINCT l.id) AS lecture_count
        FROM courses c
        LEFT JOIN lectures l ON ${lectureJoinCond}
        ${whereClause}
        GROUP BY c.id
        ORDER BY c.id ASC
      `),
      db.query('SELECT id, subject, title, original_name FROM resources')
    ]);

    const quizStatsByCode = buildQuizStatsByCode();

    const enriched = courses.map((c) => {
      const ck = normalizeSubjectCode(c.code || c.name);
      const qStat = quizStatsByCode.get(ck) || { practiceSubjectId: null, quizCount: 0, questionCount: 0 };
      const visual = resolveDefaultVisual(c.code, c.icon, c.gradient_from, c.gradient_to);

      // Đếm tài nguyên khớp theo mã môn chuẩn hóa
      let resourceCount = 0;
      const tokenRe = ck.length >= 3 ? new RegExp(`(^|[^A-Z0-9])${escapeRegExp(ck)}([^A-Z0-9]|$)`, 'i') : null;
      for (const r of resourcesRows) {
        if (normalizeSubjectCode(r.subject) === ck) {
          resourceCount++;
        } else if (tokenRe && (tokenRe.test(String(r.title || '')) || tokenRe.test(String(r.original_name || '')))) {
          resourceCount++;
        }
      }

      return {
        ...c,
        icon: visual.icon,
        gradient_from: visual.gradient_from,
        gradient_to: visual.gradient_to,
        lecture_count: Number(c.lecture_count) || 0,
        quiz_count: qStat.quizCount,
        question_count: qStat.questionCount,
        resource_count: resourceCount,
        practice_subject_id: qStat.practiceSubjectId
      };
    });

    res.json({ success: true, courses: enriched });
  } catch (error) {
    console.error('Error getAllCourses:', error);
    res.status(500).json({ error: 'Server error while loading courses' });
  }
};

// 1b. ĐỒNG BỘ MÔN HỌC TỪ QUIZZES & PRESETS VÀO BẢNG COURSES (Admin / Owner / Staff)
exports.syncCourses = async (req, res) => {
  try {
    const result = await syncCoursesFromQuizzesAndPresets();
    res.json({
      success: true,
      ...result,
      message: `Subjects synced: ${result.inserted} added, ${result.updated} normalized (${result.total} total).`
    });
  } catch (error) {
    console.error('Error syncCourses:', error);
    res.status(500).json({ error: 'Failed to sync courses: ' + error.message });
  }
};

// 2. CHI TIẾT 1 MÔN HỌC
exports.getCourseById = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.query('SELECT * FROM courses WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Course not found' });
    }
    const c = rows[0];
    const visual = resolveDefaultVisual(c.code, c.icon, c.gradient_from, c.gradient_to);
    res.json({
      success: true,
      course: { ...c, icon: visual.icon, gradient_from: visual.gradient_from, gradient_to: visual.gradient_to }
    });
  } catch (error) {
    console.error('Error getCourseById:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// 3. TẠO MÔN HỌC MỚI (Admin / Owner / Staff)
exports.createCourse = async (req, res) => {
  try {
    const {
      code,
      name,
      title,
      term = 'Term 2',
      description = '',
      icon,
      gradient_from,
      gradient_to,
      status = 'active'
    } = req.body;

    const cleanCode = String(code || '').trim();
    const cleanTitle = String(title || '').trim();
    const cleanName = String(name || cleanCode).trim();
    const cleanStatus = ALLOWED_COURSE_STATUSES.has(String(status || '').trim().toLowerCase())
      ? String(status).trim().toLowerCase()
      : 'active';

    if (!cleanCode || !cleanTitle) {
      return res.status(400).json({ error: 'Subject code and course title are required' });
    }

    // Kiểm tra trùng code không phân biệt hoa/thường
    const [existing] = await db.query('SELECT id FROM courses WHERE UPPER(TRIM(code)) = ?', [normalizeSubjectCode(cleanCode)]);
    if (existing.length > 0) {
      return res.status(400).json({ error: `Subject code ${cleanCode} already exists` });
    }

    const visual = resolveDefaultVisual(cleanCode, icon, gradient_from, gradient_to);

    const [result] = await db.query(`
      INSERT INTO courses (code, name, title, term, description, icon, gradient_from, gradient_to, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      cleanCode,
      cleanName,
      cleanTitle,
      String(term || 'Term 2').trim(),
      String(description || '').trim(),
      visual.icon,
      visual.gradient_from,
      visual.gradient_to,
      cleanStatus
    ]);

    const newId = result.insertId;
    const [created] = await db.query('SELECT * FROM courses WHERE id = ?', [newId]);

    res.status(201).json({
      success: true,
      message: 'Course created successfully!',
      course: created[0]
    });
  } catch (error) {
    console.error('Error createCourse:', error);
    res.status(500).json({ error: 'Failed to create course: ' + error.message });
  }
};

// 4. CẬP NHẬT MÔN HỌC (Admin / Owner / Staff)
exports.updateCourse = async (req, res) => {
  try {
    const { id } = req.params;
    const { code, name, title, term, description, icon, gradient_from, gradient_to, status } = req.body;

    const [existing] = await db.query('SELECT * FROM courses WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const cur = existing[0];
    const updates = [];
    const values = [];

    if (code !== undefined && String(code).trim()) {
      const nextCode = String(code).trim();
      const [dup] = await db.query('SELECT id FROM courses WHERE UPPER(TRIM(code)) = ? AND id <> ?', [normalizeSubjectCode(nextCode), id]);
      if (dup.length > 0) {
        return res.status(400).json({ error: `Subject code ${nextCode} already exists` });
      }
      updates.push('code = ?');
      values.push(nextCode);
    }
    if (name !== undefined && String(name).trim()) { updates.push('name = ?'); values.push(String(name).trim()); }
    if (title !== undefined && String(title).trim()) { updates.push('title = ?'); values.push(String(title).trim()); }
    if (term !== undefined && String(term).trim()) { updates.push('term = ?'); values.push(String(term).trim()); }
    if (description !== undefined) { updates.push('description = ?'); values.push(String(description)); }
    if (icon !== undefined && String(icon).trim()) {
      updates.push('icon = ?');
      values.push(normalizeIconKey(icon, code || cur.code));
    }
    if (gradient_from !== undefined && String(gradient_from).trim()) {
      updates.push('gradient_from = ?');
      values.push(String(gradient_from).trim());
    }
    if (gradient_to !== undefined && String(gradient_to).trim()) {
      updates.push('gradient_to = ?');
      values.push(String(gradient_to).trim());
    }
    if (status !== undefined && String(status).trim()) {
      const st = String(status).trim().toLowerCase();
      if (!ALLOWED_COURSE_STATUSES.has(st)) {
        return res.status(400).json({ error: 'Invalid status (allowed: active, draft, hidden)' });
      }
      updates.push('status = ?');
      values.push(st);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields provided to update' });
    }

    values.push(id);
    await db.query(`UPDATE courses SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updated] = await db.query('SELECT * FROM courses WHERE id = ?', [id]);
    res.json({ success: true, message: 'Course updated successfully', course: updated[0] });
  } catch (error) {
    console.error('Error updateCourse:', error);
    res.status(500).json({ error: 'Failed to update course' });
  }
};

// 5. XÓA MÔN HỌC (Admin / Owner)
exports.deleteCourse = async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await db.query('DELETE FROM courses WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Course not found for deletion' });
    }
    res.json({ success: true, message: 'Course deleted successfully' });
  } catch (error) {
    console.error('Error deleteCourse:', error);
    res.status(500).json({ error: 'Failed to delete course' });
  }
};

// 6. LẤY DANH SÁCH BÀI GIẢNG CỦA 1 MÔN
exports.getCourseLectures = async (req, res) => {
  try {
    const { courseId } = req.params;
    const [lectures] = await db.query(`
      SELECT id, course_id, chapter_order, title, type, duration_min, video_url, description,
             status, video_source, youtube_id, thumbnail_url,
             DATE_FORMAT(created_at, '%Y-%m-%d') AS dateAdded
      FROM lectures
      WHERE course_id = ?
      ORDER BY chapter_order ASC, id ASC
    `, [courseId]);

    res.json({ success: true, lectures });
  } catch (error) {
    console.error('Error getCourseLectures:', error);
    res.status(500).json({ error: 'Failed to load lectures' });
  }
};

// 7. CHI TIẾT 1 BÀI GIẢNG (Đầy đủ Overview, Resources, Comments)
exports.getLectureDetail = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.query(`
      SELECT l.*, c.name AS course_name, c.title AS course_title, c.code AS course_code,
             c.gradient_from, c.gradient_to, c.icon AS course_icon
      FROM lectures l
      JOIN courses c ON l.course_id = c.id
      WHERE l.id = ?
    `, [id]);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Lecture not found' });
    }

    const lecture = rows[0];
    if (typeof lecture.key_takeaways === 'string') {
      try { lecture.key_takeaways = JSON.parse(lecture.key_takeaways); } catch (e) {}
    }

    // Lấy resources
    const [resources] = await db.query('SELECT * FROM lecture_resources WHERE lecture_id = ? ORDER BY id ASC', [id]);
    lecture.resources = resources;

    // Lấy comments
    const [comments] = await db.query(`
      SELECT id, user_id, user_name, user_role, user_avatar, content, DATE_FORMAT(created_at, '%H:%i %d/%m/%Y') AS created_at
      FROM lecture_comments
      WHERE lecture_id = ?
      ORDER BY id DESC
    `, [id]);
    lecture.comments = comments;

    res.json({ success: true, lecture });
  } catch (error) {
    console.error('Error getLectureDetail:', error);
    res.status(500).json({ error: 'Failed to load lecture details' });
  }
};

// 8. TẠO BÀI GIẢNG MỚI (Admin / Owner / Staff)
exports.createLecture = async (req, res) => {
  let conn;
  try {
    let {
      course_id,
      title,
      chapter_order,
      type = 'video',
      duration_min,
      video_url = '',
      description = '',
      key_takeaways = [],
      overview_html = '',
      status = 'in-progress',
      resources = [],
      video_source = 'file'
    } = req.body;

    if (!course_id || !title) {
      return res.status(400).json({ error: 'Course ID and lecture title are required' });
    }

    if (video_source !== 'file' && video_source !== 'youtube') {
      return res.status(400).json({ error: 'Invalid video source (allowed: "file" or "youtube")' });
    }

    let finalVideoUrl = typeof video_url === 'string' ? video_url.trim() : '';
    let finalYoutubeId = null;
    let finalThumbnailUrl = null;
    let finalDurationMin = 15;

    if (video_source === 'youtube') {
      const rawInput = req.body.youtube_id || finalVideoUrl;
      const extractedId = extractYouTubeId(rawInput);
      if (!extractedId) {
        return res.status(400).json({ error: 'Invalid YouTube URL' });
      }
      finalYoutubeId = extractedId;
      finalVideoUrl = canonicalWatchUrl(extractedId);
      finalThumbnailUrl = thumbnailUrl(extractedId);

      const parsedDur = parseInt(duration_min, 10);
      if (isNaN(parsedDur) || parsedDur < 1) {
        return res.status(400).json({ error: 'Please enter a valid lecture duration (minutes >= 1)' });
      }
      finalDurationMin = parsedDur;
    } else {
      // video_source === 'file'
      const parsedDur = parseInt(duration_min, 10);
      if (!isNaN(parsedDur) && parsedDur >= 1) {
        finalDurationMin = parsedDur;
      }
    }

    const takeawaysJson = Array.isArray(key_takeaways) ? JSON.stringify(key_takeaways) : JSON.stringify([]);

    conn = await db.getConnection();
    await conn.beginTransaction();

    if (chapter_order === undefined || chapter_order === null || isNaN(parseInt(chapter_order, 10))) {
      const [[maxOrderRow]] = await conn.query('SELECT COALESCE(MAX(chapter_order), 0) + 1 AS nextOrder FROM lectures WHERE course_id = ?', [course_id]);
      chapter_order = maxOrderRow.nextOrder;
    } else {
      chapter_order = parseInt(chapter_order, 10);
    }

    const [result] = await conn.query(`
      INSERT INTO lectures (course_id, chapter_order, title, type, duration_min, video_url, description, key_takeaways, overview_html, status, video_source, youtube_id, thumbnail_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [course_id, chapter_order, title.trim(), type, finalDurationMin, finalVideoUrl, description, takeawaysJson, overview_html, status, video_source, finalYoutubeId, finalThumbnailUrl]);

    const newLectureId = result.insertId;

    // Đính kèm resources nếu có
    if (Array.isArray(resources) && resources.length > 0) {
      for (const r of resources) {
        if (r.title && r.url) {
          await conn.query(`
            INSERT INTO lecture_resources (lecture_id, title, type, size, url)
            VALUES (?, ?, ?, ?, ?)
          `, [newLectureId, r.title, r.type || 'pdf', r.size || '1.0 MB', r.url]);
        }
      }
    }

    await conn.commit();

    // Phát thông báo bài giảng mới cho tất cả thành viên active
    try {
      if (status !== 'draft' && status !== 'hidden') {
        const { notifyAllActive } = require('../utils/notify');
        await notifyAllActive(req.user.id, 'lecture', {
          lectureId: newLectureId,
          meta: title.trim()
        });
      }
    } catch (notifErr) {
      console.error('Error sending new lecture notification:', notifErr);
    }

    res.status(201).json({
      success: true,
      message: 'Lecture created successfully!',
      lectureId: newLectureId
    });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error('Error createLecture:', error);
    res.status(500).json({ error: 'Failed to create lecture: ' + error.message });
  } finally {
    if (conn) conn.release();
  }
};

// 9. CẬP NHẬT BÀI GIẢNG (Admin / Owner / Staff)
exports.updateLecture = async (req, res) => {
  let conn;
  try {
    const { id } = req.params;
    const {
      course_id,
      title,
      chapter_order,
      type,
      duration_min,
      video_url,
      description,
      key_takeaways,
      overview_html,
      status,
      resources,
      video_source,
      youtube_id
    } = req.body;

    conn = await db.getConnection();
    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT id, video_source, youtube_id, video_url FROM lectures WHERE id = ?', [id]);
    if (existing.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Lecture not found for update' });
    }

    const currentLecture = existing[0];

    if (video_source !== undefined && video_source !== 'file' && video_source !== 'youtube') {
      await conn.rollback();
      return res.status(400).json({ error: 'Invalid video source (allowed: "file" or "youtube")' });
    }

    const targetSource = video_source !== undefined ? video_source : (currentLecture.video_source || 'file');

    const updates = [];
    const values = [];

    if (course_id) { updates.push('course_id = ?'); values.push(course_id); }
    if (title) { updates.push('title = ?'); values.push(title.trim()); }
    if (chapter_order !== undefined) { updates.push('chapter_order = ?'); values.push(chapter_order); }
    if (type) { updates.push('type = ?'); values.push(type); }

    if (duration_min !== undefined) {
      const parsedDur = parseInt(duration_min, 10);
      if (isNaN(parsedDur) || parsedDur < 1) {
        await conn.rollback();
        return res.status(400).json({ error: 'Lecture duration must be an integer >= 1 minute' });
      }
      updates.push('duration_min = ?');
      values.push(parsedDur);
    }

    if (targetSource === 'youtube') {
      const rawInput = youtube_id || video_url || (targetSource === currentLecture.video_source ? (currentLecture.youtube_id || currentLecture.video_url) : null);
      if (video_source === 'youtube' || video_url !== undefined || youtube_id !== undefined) {
        const extractedId = extractYouTubeId(rawInput);
        if (!extractedId) {
          await conn.rollback();
          return res.status(400).json({ error: 'Invalid YouTube URL' });
        }
        updates.push('video_source = ?', 'youtube_id = ?', 'thumbnail_url = ?', 'video_url = ?');
        values.push('youtube', extractedId, thumbnailUrl(extractedId), canonicalWatchUrl(extractedId));
      }
    } else {
      // targetSource === 'file'
      if (video_source === 'file') {
        updates.push('video_source = ?', 'youtube_id = ?', 'thumbnail_url = ?');
        values.push('file', null, null);
      }
      if (video_url !== undefined) {
        updates.push('video_url = ?');
        values.push(video_url.trim());
      }
    }

    if (description !== undefined) { updates.push('description = ?'); values.push(description); }
    if (key_takeaways !== undefined) {
      updates.push('key_takeaways = ?');
      values.push(Array.isArray(key_takeaways) ? JSON.stringify(key_takeaways) : key_takeaways);
    }
    if (overview_html !== undefined) { updates.push('overview_html = ?'); values.push(overview_html); }
    if (status) { updates.push('status = ?'); values.push(status); }

    if (updates.length > 0) {
      values.push(id);
      await conn.query(`UPDATE lectures SET ${updates.join(', ')} WHERE id = ?`, values);
    }

    // Cập nhật resources nếu truyền mảng mới
    if (Array.isArray(resources)) {
      await conn.query('DELETE FROM lecture_resources WHERE lecture_id = ?', [id]);
      for (const r of resources) {
        if (r.title && r.url) {
          await conn.query(`
            INSERT INTO lecture_resources (lecture_id, title, type, size, url)
            VALUES (?, ?, ?, ?, ?)
          `, [id, r.title, r.type || 'pdf', r.size || '1.0 MB', r.url]);
        }
      }
    }

    await conn.commit();

    res.json({ success: true, message: 'Lecture updated successfully' });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error('Error updateLecture:', error);
    res.status(500).json({ error: 'Failed to update lecture: ' + error.message });
  } finally {
    if (conn) conn.release();
  }
};

// 10. XÓA BÀI GIẢNG (Admin / Owner / Staff)
exports.deleteLecture = async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await db.query('DELETE FROM lectures WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Lecture not found for deletion' });
    }
    res.json({ success: true, message: 'Lecture deleted successfully' });
  } catch (error) {
    console.error('Error deleteLecture:', error);
    res.status(500).json({ error: 'Failed to delete lecture' });
  }
};

// 11. DUYỆT TÌM CÁC TỆP VIDEO CÓ SẴN TRONG THƯ MỤC document/Lectures/
exports.browseLocalVideos = async (req, res) => {
  try {
    const baseDir = path.join(__dirname, '../../document/Lectures');
    const videoFiles = [];

    function scanFolder(dir) {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanFolder(fullPath);
        } else if (/\.(mp4|webm|mov|mkv)$/i.test(entry.name)) {
          // Tính relative URL từ thư mục gốc dự án
          const relPath = path.relative(path.join(__dirname, '../../'), fullPath).replace(/\\/g, '/');
          const stat = fs.statSync(fullPath);
          const sizeMB = (stat.size / (1024 * 1024)).toFixed(1) + ' MB';
          videoFiles.push({
            name: entry.name,
            url: '/' + relPath,
            size: sizeMB,
            fullPath: fullPath
          });
        }
      }
    }

    scanFolder(baseDir);

    for (const v of videoFiles) {
      const durSec = await getVideoDurationSeconds(v.fullPath);
      if (durSec) {
        v.duration_sec = durSec;
        v.duration_min = Math.ceil(durSec / 60);
        v.formatted_duration = formatDuration(durSec);
      }
    }

    res.json({ success: true, videos: videoFiles });
  } catch (error) {
    console.error('Error browseLocalVideos:', error);
    res.status(500).json({ error: 'Failed to browse local videos' });
  }
};

// 12. THẢO LUẬN / BÌNH LUẬN (COMMENTS)
exports.getComments = async (req, res) => {
  try {
    const { lectureId } = req.params;
    const [comments] = await db.query(`
      SELECT id, user_id, user_name, user_role, user_avatar, content, DATE_FORMAT(created_at, '%H:%i %d/%m/%Y') AS created_at
      FROM lecture_comments
      WHERE lecture_id = ?
      ORDER BY id DESC
    `, [lectureId]);
    res.json({ success: true, comments });
  } catch (error) {
    console.error('Error getComments:', error);
    res.status(500).json({ error: 'Failed to load comments' });
  }
};

exports.addComment = async (req, res) => {
  try {
    const { lectureId } = req.params;
    const { content } = req.body;

    const parsedLecId = parseInt(lectureId, 10);
    if (isNaN(parsedLecId) || parsedLecId <= 0) {
      return res.status(400).json({ error: 'Invalid lecture ID' });
    }

    const [lectureRows] = await db.query('SELECT id FROM lectures WHERE id = ?', [parsedLecId]);
    if (lectureRows.length === 0) {
      return res.status(404).json({ error: 'Lecture not found' });
    }

    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Comment content cannot be empty' });
    }

    const trimmedContent = content.trim();
    if (trimmedContent.length > 1000) {
      return res.status(400).json({ error: 'Comment cannot exceed 1000 characters' });
    }

    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: 'You must sign in to post a comment' });
    }

    const userId = req.user.id;
    const userName = req.user.username || 'Member';
    const userRole = req.user.role || 'member';
    const userAvatar = req.user.avatar_url || (userName ? userName.substring(0, 1).toUpperCase() : 'U');

    const [result] = await db.query(`
      INSERT INTO lecture_comments (lecture_id, user_id, user_name, user_role, user_avatar, content)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [parsedLecId, userId, userName, userRole, userAvatar, trimmedContent]);

    const [created] = await db.query(`
      SELECT id, user_id, user_name, user_role, user_avatar, content, DATE_FORMAT(created_at, '%H:%i %d/%m/%Y') AS created_at
      FROM lecture_comments
      WHERE id = ?
    `, [result.insertId]);

    res.status(201).json({ success: true, comment: created[0] });
  } catch (error) {
    console.error('Error addComment:', error);
    res.status(500).json({ error: 'Failed to post comment' });
  }
};

exports.deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    // Chỉ tác giả comment hoặc Staff/Admin/Owner được xóa
    const [comment] = await db.query('SELECT * FROM lecture_comments WHERE id = ?', [commentId]);
    if (comment.length === 0) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    const isAuthor = req.user && req.user.id && req.user.id === comment[0].user_id;
    const isPrivileged = req.user && ['owner', 'admin', 'staff'].includes(req.user.role);

    if (!isAuthor && !isPrivileged) {
      return res.status(403).json({ error: 'You do not have permission to delete this comment' });
    }

    await db.query('DELETE FROM lecture_comments WHERE id = ?', [commentId]);
    res.json({ success: true, message: 'Comment deleted' });
  } catch (error) {
    console.error('Error deleteComment:', error);
    res.status(500).json({ error: 'Failed to delete comment' });
  }
};
