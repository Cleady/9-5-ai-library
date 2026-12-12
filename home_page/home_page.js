;(function () {
  'use strict';
  
  if (!window.Lib95 || !window.Lib95.practice || !window.Lib95.practice.core) {
    return;
  }

  const core = window.Lib95.practice.core;

  function renderSubjectTile(sub, className) {
    if (window.Lib95 && window.Lib95.subjectTheme && window.Lib95.subjectTheme.renderTileHtml) {
      return window.Lib95.subjectTheme.renderTileHtml(sub, { className: className || '' });
    }
    return '<span class="subject-icon ' + (sub.icon || 'subject1-icon') + '" aria-hidden="true"></span>';
  }

  function initDashboard() {
    renderSubjects();
    initViewAllModal();
    renderContinueLearning();
    renderLatestScore();
    renderRecentActivity();
    initLearningStreak();

    // Sync subject metadata (names, icons, pastel colors) from MySQL courses
    if (window.Lib95 && window.Lib95.subjectTheme && window.Lib95.subjectTheme.fetchCourses) {
      window.Lib95.subjectTheme.fetchCourses().then(function (courses) {
        if (window.Lib95.subjectTheme.syncPracticeSubjectsMetadata(courses)) {
          renderSubjects();
        }
      });
    }
  }

  // --- Seeded PRNG and Selection Utilities ---
  function hashString(str) {
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash;
  }

  function mulberry32(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, randomFn) {
    const result = arr.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const temp = result[i];
      result[i] = result[j];
      result[j] = temp;
    }
    return result;
  }

  function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getUserId() {
    try {
      const raw = localStorage.getItem('user');
      if (raw) {
        const u = JSON.parse(raw);
        if (u) {
          return u.id || u._id || u.username || 'guest';
        }
      }
    } catch (e) {}
    return 'guest';
  }

  function getDailySeed() {
    return `${getLocalDateString()}:${getUserId()}`;
  }

  function getSubjectProgress(sub) {
    const totalQuizzes = (core.getQuizzes ? core.getQuizzes(sub.id) : []).length;
    const allAttempts = (core.getAttempts ? core.getAttempts() : []).filter(function (a) {
      return a && a.type === 'quiz' && Number(a.subjectId) === Number(sub.id);
    });
    const attemptedQuizIds = new Set(allAttempts.map(function (a) { return a.refId; }));
    const attemptedQuizzes = attemptedQuizIds.size;
    const percent = totalQuizzes > 0 ? Math.min(100, Math.round((attemptedQuizzes / totalQuizzes) * 100)) : 0;
    const attemptCount = allAttempts.length;

    return {
      percent: percent,
      attemptedQuizzes: attemptedQuizzes,
      totalQuizzes: totalQuizzes,
      attemptCount: attemptCount
    };
  }

  function getFeaturedSubjects(items, limit, seed) {
    if (limit === undefined) limit = 6;
    if (!items || items.length === 0) return [];

    const mapped = items.map(item => {
      const pct = typeof item.percent === 'number'
        ? item.percent
        : (item.progress && typeof item.progress.percent === 'number' ? item.progress.percent : 0);
      return { item, percent: pct };
    });

    const percentMap = new Map();
    for (const entry of mapped) {
      if (!percentMap.has(entry.percent)) {
        percentMap.set(entry.percent, []);
      }
      percentMap.get(entry.percent).push(entry.item);
    }

    const sortedPercents = Array.from(percentMap.keys()).sort((a, b) => b - a);
    const seedStr = String(seed !== undefined ? seed : getDailySeed());
    const seedInt = hashString(seedStr);
    const random = mulberry32(seedInt);

    const result = [];
    for (const pct of sortedPercents) {
      const group = percentMap.get(pct);
      const shuffledGroup = shuffleArray(group, random);
      for (const item of shuffledGroup) {
        result.push(item);
      }
    }

    return result.slice(0, limit);
  }

  function renderSubjects() {
    const grid = document.querySelector('.subject-grid');
    if (!grid) return;

    const allSubjects = core.getSubjects();
    const subjectsWithProgress = allSubjects.map(sub => {
      return {
        ...sub,
        progress: getSubjectProgress(sub)
      };
    });

    const featured = getFeaturedSubjects(subjectsWithProgress, 6, getDailySeed());
    let html = '';

    featured.forEach(sub => {
      const displayProgress = sub.progress.percent;
      const isFav = core.isSubjectFavorited ? core.isSubjectFavorited(sub.id) : false;

      html += `
        <li>
            <article class="card subject-card" data-subject-id="${sub.id}">
                <button type="button" class="subject-fav-btn ${isFav ? 'is-favorited' : ''}" data-subject-id="${sub.id}" aria-label="Favorite ${sub.name}" title="${isFav ? 'Remove from favorites' : 'Add to favorites'}">
                    <svg class="star-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                </button>
                ${renderSubjectTile(sub)}
                <div class="subject-info">
                    <h3 class="subject-name">${sub.name}</h3>
                    <p class="subject-desc">${sub.code || sub.title}</p>
                    <div class="progress-row">
                        <progress class="progress" value="${displayProgress}" max="100" aria-label="${sub.name} progress">${displayProgress}%</progress>
                        <span class="progress-label">${displayProgress}%</span>
                    </div>
                    <div class="subject-actions">
                        <a href="../pages/lectures/lectures.html" class="chip chip-outline">Lectures</a>
                        <a href="../pages/practice/practice-subject.html?subject=${sub.id}" class="chip chip-soft">Practice</a>
                    </div>
                </div>
            </article>
        </li>
      `;
    });

    grid.innerHTML = html;

    // Gắn sự kiện click cho nút ngôi sao yêu thích
    grid.querySelectorAll('.subject-fav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const subId = Number(btn.dataset.subjectId);
        if (core.toggleSubjectFavorite) {
          const nowFav = core.toggleSubjectFavorite(subId);
          btn.classList.toggle('is-favorited', nowFav);
          btn.title = nowFav ? 'Remove from favorites' : 'Add to favorites';
        }
      });
    });

    // Lắng nghe thay đổi favorites từ các tab khác (Practice/Favorites)
    window.addEventListener('storage', (e) => {
      if (e.key === 'lib95:favorites:subjects') {
        grid.querySelectorAll('.subject-fav-btn').forEach(btn => {
          const subId = Number(btn.dataset.subjectId);
          const isFav = core.isSubjectFavorited ? core.isSubjectFavorited(subId) : false;
          btn.classList.toggle('is-favorited', isFav);
          btn.title = isFav ? 'Remove from favorites' : 'Add to favorites';
        });
      }
    });
  }

  function initViewAllModal() {
    const trigger = document.getElementById('view-all-subjects');
    const modal = document.getElementById('home-subjects-modal');
    if (!trigger || !modal) return;

    const closeBtn = document.getElementById('home-subjects-modal-close');
    const searchInput = document.getElementById('home-subjects-search-input');
    const listEl = document.getElementById('home-subjects-modal-list');
    const emptyEl = document.getElementById('home-subjects-modal-empty');

    let lastFocusedElement = null;

    function renderModalList(filterQuery) {
      if (!listEl) return;
      const q = (filterQuery || '').trim().toLowerCase();
      const allSubjects = core.getSubjects();
      let visibleCount = 0;
      let html = '';

      allSubjects.forEach(sub => {
        const nameMatch = (sub.name || '').toLowerCase().includes(q);
        const codeMatch = (sub.title || '').toLowerCase().includes(q);

        if (!q || nameMatch || codeMatch) {
          visibleCount++;
          const progress = getSubjectProgress(sub);
          const pct = progress.percent;

          html += `
            <li class="home-subjects-modal-item" data-subject-id="${sub.id}">
              <div class="home-subjects-modal-item-left">
                ${renderSubjectTile(sub)}
                <div class="home-subjects-modal-item-info">
                  <h3 class="home-subjects-modal-item-name">${sub.name}</h3>
                  <p class="home-subjects-modal-item-desc">${sub.code || sub.title}</p>
                  <div class="progress-row">
                    <progress class="progress" value="${pct}" max="100" aria-label="${sub.name} progress">${pct}%</progress>
                    <span class="progress-label">${pct}%</span>
                  </div>
                </div>
              </div>
              <div class="home-subjects-modal-item-actions">
                <a href="/pages/lectures/lectures.html" class="chip chip-outline">Lectures</a>
                <a href="/pages/practice/practice-subject.html?subject=${sub.id}" class="chip chip-soft">Practice</a>
              </div>
            </li>
          `;
        }
      });

      listEl.innerHTML = html;
      if (emptyEl) {
        emptyEl.hidden = visibleCount > 0;
      }
    }

    function openModal() {
      lastFocusedElement = document.activeElement;
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      if (searchInput) {
        searchInput.value = '';
      }
      renderModalList('');
      setTimeout(() => {
        if (searchInput) {
          searchInput.focus();
        }
      }, 50);
    }

    function closeModal() {
      modal.hidden = true;
      document.body.style.overflow = '';
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
      }
    }

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      openModal();
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        closeModal();
      });
    }

    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModal();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (modal.hidden) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
        return;
      }

      if (e.key === 'Tab') {
        const focusable = modal.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const focusableArr = Array.prototype.filter.call(
          focusable,
          el => !el.hidden && el.offsetParent !== null
        );
        if (focusableArr.length === 0) return;

        const first = focusableArr[0];
        const last = focusableArr[focusableArr.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    });

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        renderModalList(searchInput.value);
      });
    }
  }

  function renderContinueLearning() {
    const cardBody = document.querySelector('.card-continue .continue-body');
    if (!cardBody) return;
    
    const inProgress = core.getLatestInProgress();
    if (!inProgress) {
       const attempts = core.getAttempts();
       if (attempts.length > 0) {
          const latestAtt = attempts[0];
          const subject = core.getSubjectById(latestAtt.subjectId);
          const quizzes = core.getQuizzes(latestAtt.subjectId);
          quizzes.sort((a, b) => a.order - b.order);
          
          const lastQuiz = core.getQuizById(latestAtt.refId);
          let nextQuiz = null;
          if (lastQuiz) {
              const lastIdx = quizzes.findIndex(q => q.id === lastQuiz.id);
              if (lastIdx !== -1 && lastIdx < quizzes.length - 1) {
                  nextQuiz = quizzes[lastIdx + 1];
              }
          }
          if (!nextQuiz && quizzes.length > 0) {
              nextQuiz = quizzes[0];
          }

          if (nextQuiz) {
              cardBody.innerHTML = `
                <span class="continue-thumb" aria-hidden="true"></span>
                <div class="continue-info">
                    <h3 class="continue-title">${nextQuiz.title}</h3>
                    <p class="continue-meta">${subject ? subject.name : ''} · Up Next</p>
                    <div class="progress-row">
                        <progress class="progress" value="0" max="100">0%</progress>
                        <span class="progress-label">0%</span>
                    </div>
                    <p class="continue-last">
                        Ready to start
                    </p>
                </div>
                <a href="../pages/practice/practice-quiz-intro.html?quiz=${nextQuiz.id}" class="button-primary">Start</a>
              `;
              return;
          }
       }
       cardBody.innerHTML = '<p>No practice in progress. Choose a subject to begin.</p>';
       return;
    }

    const subject = core.getSubjectById(inProgress.subjectId);
    let title = '';
    if (inProgress.type === 'quiz') {
      const qz = core.getQuizById(inProgress.refId);
      title = qz ? qz.title : 'Quiz';
    } else {
      const ex = core.getExerciseById(inProgress.refId);
      title = ex ? ex.title : 'Exercise';
    }
    
    cardBody.innerHTML = `
      <span class="continue-thumb" aria-hidden="true"></span>
      <div class="continue-info">
          <h3 class="continue-title">${title}</h3>
          <p class="continue-meta">${subject ? subject.name : ''} · In Progress</p>
          <div class="progress-row">
              <progress class="progress" value="${inProgress.progress}" max="100">${inProgress.progress}%</progress>
              <span class="progress-label">${inProgress.progress}%</span>
          </div>
          <p class="continue-last">
              Last active · <time>${core.formatDate(new Date())}</time>
          </p>
      </div>
      <a href="../pages/practice/practice-quiz.html?quiz=${inProgress.refId}" class="button-primary">Continue</a>
    `;
  }

  function renderLatestScore() {
    const cardQuizBody = document.querySelector('.card-quiz .quiz-body');
    if (!cardQuizBody) return;

    const attempts = core.getAttempts();
    const latest = attempts.length > 0 ? attempts[0] : null;

    if (!latest || latest.score === null || latest.score === undefined) {
       cardQuizBody.innerHTML = '<p style="padding-top:20px;">No completed quizzes yet.</p>';
       return;
    }

    const subject = core.getSubjectById(latest.subjectId);
    let qzName = 'Quiz';
    if (latest.type === 'quiz') {
      const qz = core.getQuizById(latest.refId);
      if (qz) qzName = qz.title;
    }

    let badgeText = 'Great job!';
    if (latest.score < 50) badgeText = 'Keep trying!';
    else if (latest.score < 70) badgeText = 'Good effort!';
    
    cardQuizBody.innerHTML = `
        <div class="score-ring" style="--value: ${latest.score}" role="img" aria-label="Score ${latest.score} percent">
            <span class="score-value">${latest.score}%</span>
        </div>
        <div class="quiz-info">
            <p class="quiz-subject">${subject ? subject.name : ''}</p>
            <p class="quiz-name" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:180px;" title="${qzName}">${qzName}</p>
            <p class="quiz-date"><time>${core.formatDate(latest.finishedAt)}</time></p>
            <p class="quiz-badge"><span class="badge-icon" aria-hidden="true"></span>${badgeText}</p>
        </div>
    `;
  }

  function renderRecentActivity() {
    const tbody = document.querySelector('.activity-table tbody');
    if (!tbody) return;

    const attempts = core.getAttempts();
    let html = '';

    if (attempts.length === 0) {
      html = '<tr><td colspan="6" style="text-align:center;">No recent activity</td></tr>';
    } else {
      const latest5 = attempts.slice(0, 5);
      latest5.forEach((att, idx) => {
        const subject = core.getSubjectById(att.subjectId);
        let title = 'Quiz';
        if (att.type === 'quiz') {
          const qz = core.getQuizById(att.refId);
          if (qz) title = qz.title;
        }

        let scoreText = (att.score !== null && att.score !== undefined) ? att.score + '%' : '--';
        
        let scoreClass = 'score-average'; // fallback
        if (att.score !== null && att.score !== undefined) {
           if (att.score >= 80) scoreClass = 'score-good';
           else if (att.score >= 50) scoreClass = 'score-average';
           else scoreClass = 'score-poor';
        }

        html += `
          <tr>
            <td>${idx + 1}</td>
            <td style="max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${title}">${title}</td>
            <td>${subject ? subject.name : ''}</td>
            <td>${core.formatDateShort(att.finishedAt)}</td>
            <td><span class="score-chip ${scoreClass}">${scoreText}</span></td>
            <td><a href="../pages/practice/practice-result.html?attempt=${att.id}" class="action-btn" aria-label="View Details">
               <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </a></td>
          </tr>
        `;
      });
    }

    tbody.innerHTML = html;
  }

  // --- Learning Streak (Real MySQL UTC+7 Streak + 4 Custom SVG Tiers) ---
  const STREAK_TIERS = {
    sprout: {
      label: 'Sprout',
      nextName: 'Flame',
      quote: '"Every great habit starts with a single day."',
      svg:
        '<svg class="streak-svg streak-svg--sprout" viewBox="0 0 40 40" width="38" height="38" fill="none" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="streak-sprout-left" x1="8" y1="12" x2="20" y2="26" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#86efac"/>' +
              '<stop offset="55%" stop-color="#4ade80"/>' +
              '<stop offset="100%" stop-color="#16a34a"/>' +
            '</linearGradient>' +
            '<linearGradient id="streak-sprout-right" x1="33" y1="8" x2="20" y2="25" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#4ade80"/>' +
              '<stop offset="100%" stop-color="#15803d"/>' +
            '</linearGradient>' +
            '<linearGradient id="streak-sprout-stem" x1="20" y1="18" x2="20" y2="34" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#22c55e"/>' +
              '<stop offset="100%" stop-color="#15803d"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path d="M11 33.5C13.8 31.3 16.8 30.5 20 30.5C23.2 30.5 26.2 31.3 29 33.5" stroke="#16a34a" stroke-opacity="0.35" stroke-width="2.4" stroke-linecap="round"/>' +
          '<path d="M19.5 23.5C13 23.5 8.5 19.2 8.5 13.2C14.3 12.7 19.3 16.4 19.8 22.8" fill="url(#streak-sprout-left)"/>' +
          '<path d="M11.6 15.8C14.2 17.4 16.8 19.6 18.8 22.2" stroke="#dcfce7" stroke-width="1.35" stroke-linecap="round" opacity="0.85"/>' +
          '<path d="M20.2 21.8C20.4 14.5 25.5 9.5 32.2 9.5C32.2 16.4 27.6 21.6 20.6 22.1" fill="url(#streak-sprout-right)"/>' +
          '<path d="M29.2 12.6C26.4 14.8 23.5 17.6 21.2 20.8" stroke="#dcfce7" stroke-width="1.35" stroke-linecap="round" opacity="0.85"/>' +
          '<path d="M20 31.5V21.5" stroke="url(#streak-sprout-stem)" stroke-width="2.6" stroke-linecap="round"/>' +
        '</svg>'
    },
    flame: {
      label: 'Flame',
      nextName: 'Crown',
      quote: '"You\'re on fire! Consistency turns goals into results."',
      svg:
        '<svg class="streak-svg streak-svg--flame" viewBox="0 0 40 40" width="38" height="38" fill="none" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="streak-flame-outer" x1="20" y1="5" x2="20" y2="35" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#fdba74"/>' +
              '<stop offset="35%" stop-color="#fb923c"/>' +
              '<stop offset="78%" stop-color="#f97316"/>' +
              '<stop offset="100%" stop-color="#ef4444"/>' +
            '</linearGradient>' +
            '<linearGradient id="streak-flame-inner" x1="20" y1="16" x2="20" y2="33" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#fef9c3"/>' +
              '<stop offset="55%" stop-color="#fde047"/>' +
              '<stop offset="100%" stop-color="#fb923c"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path d="M21.2 5.2C21.6 10.2 17.4 12.8 16.2 16.5C15.5 18.6 16.4 20.4 17.4 21.1C15.2 20.4 14 18.4 14.3 15.8C11.1 18.2 9.4 21.8 9.8 25.8C10.3 31.1 14.8 34.8 20.3 34.8C26.3 34.8 30.6 30.4 30.6 24.4C30.6 18.1 26.8 13.7 24.3 10.6C23.1 9.1 21.8 7.4 21.2 5.2Z" fill="url(#streak-flame-outer)"/>' +
          '<path d="M20.3 17.2C20.7 20.4 23.8 22.3 24.2 26.1C24.5 29.4 22.4 31.8 19.7 31.8C16.9 31.8 15.1 29.5 15.3 26.7C15.5 24 17.3 22.1 18.2 20.6C18.9 19.4 19.7 18.4 20.3 17.2Z" fill="url(#streak-flame-inner)"/>' +
        '</svg>'
    },
    crown: {
      label: 'Crown',
      nextName: 'Trophy',
      quote: '"A full month of dedication. Truly unstoppable!"',
      svg:
        '<svg class="streak-svg streak-svg--crown" viewBox="0 0 40 40" width="38" height="38" fill="none" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="streak-crown-body" x1="20" y1="9" x2="20" y2="30" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#fef08a"/>' +
              '<stop offset="45%" stop-color="#fde047"/>' +
              '<stop offset="100%" stop-color="#f59e0b"/>' +
            '</linearGradient>' +
            '<linearGradient id="streak-crown-band" x1="8" y1="30" x2="32" y2="30" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#d97706"/>' +
              '<stop offset="50%" stop-color="#f59e0b"/>' +
              '<stop offset="100%" stop-color="#d97706"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path d="M7.5 15.2L13.4 21.2L20 11.4L26.6 21.2L32.5 15.2L29.8 28.4H10.2L7.5 15.2Z" fill="url(#streak-crown-body)" stroke="#d97706" stroke-width="1.2" stroke-linejoin="round"/>' +
          '<rect x="9.6" y="28.2" width="20.8" height="3.8" rx="1.9" fill="url(#streak-crown-band)"/>' +
          '<circle cx="7.4" cy="13.8" r="2.1" fill="#fde047" stroke="#d97706" stroke-width="0.9"/>' +
          '<circle cx="20" cy="9.6" r="2.5" fill="#fef08a" stroke="#d97706" stroke-width="0.9"/>' +
          '<circle cx="32.6" cy="13.8" r="2.1" fill="#fde047" stroke="#d97706" stroke-width="0.9"/>' +
          '<path d="M20 20.5L22.2 23.2L20 25.9L17.8 23.2L20 20.5Z" fill="#fffbeb"/>' +
          '<circle cx="14.4" cy="24.2" r="1.15" fill="#fef9c3"/>' +
          '<circle cx="25.6" cy="24.2" r="1.15" fill="#fef9c3"/>' +
        '</svg>'
    },
    trophy: {
      label: 'Trophy',
      nextName: null,
      quote: '"Legendary discipline. You\'ve mastered the art of showing up."',
      svg:
        '<svg class="streak-svg streak-svg--trophy" viewBox="0 0 40 40" width="38" height="38" fill="none" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="streak-trophy-cup" x1="10" y1="7" x2="30" y2="30" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#facc15"/>' +
              '<stop offset="52%" stop-color="#e879f9"/>' +
              '<stop offset="100%" stop-color="#a855f7"/>' +
            '</linearGradient>' +
            '<linearGradient id="streak-trophy-base" x1="13" y1="29" x2="27" y2="35" gradientUnits="userSpaceOnUse">' +
              '<stop offset="0%" stop-color="#eab308"/>' +
              '<stop offset="100%" stop-color="#9333ea"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path d="M12.2 11.2H8.5C7.7 11.2 7.2 11.9 7.3 12.7C7.9 17 10.2 19.6 13.6 20.2" stroke="url(#streak-trophy-cup)" stroke-width="2.1" stroke-linecap="round"/>' +
          '<path d="M27.8 11.2H31.5C32.3 11.2 32.8 11.9 32.7 12.7C32.1 17 29.8 19.6 26.4 20.2" stroke="url(#streak-trophy-cup)" stroke-width="2.1" stroke-linecap="round"/>' +
          '<path d="M11.6 8.8H28.4V16.8C28.4 21.8 24.7 25.6 20 25.6C15.3 25.6 11.6 21.8 11.6 16.8V8.8Z" fill="url(#streak-trophy-cup)"/>' +
          '<path d="M20 25.6V29.8" stroke="url(#streak-trophy-base)" stroke-width="2.8" stroke-linecap="round"/>' +
          '<path d="M14.2 30.2H25.8L27 33.8H13L14.2 30.2Z" fill="url(#streak-trophy-base)"/>' +
          '<path d="M20 12.4L21.35 15.1L24.3 15.52L22.15 17.6L22.66 20.52L20 19.12L17.34 20.52L17.85 17.6L15.7 15.52L18.65 15.1L20 12.4Z" fill="#fef9c3"/>' +
          '<path d="M7.5 6.8L8.1 8.2L9.5 8.8L8.1 9.4L7.5 10.8L6.9 9.4L5.5 8.8L6.9 8.2L7.5 6.8Z" fill="#facc15"/>' +
          '<path d="M32.8 6.2L33.3 7.4L34.5 7.9L33.3 8.4L32.8 9.6L32.3 8.4L31.1 7.9L32.3 7.4L32.8 6.2Z" fill="#c084fc"/>' +
          '<circle cx="34.2" cy="21.5" r="1.1" fill="#fde047"/>' +
        '</svg>'
    }
  };

  function formatStreakDays(count) {
    const n = Math.max(0, Number(count) || 0);
    return n === 1 ? '1 day' : n + ' days';
  }

  function formatDisplayDate(isoDateStr) {
    if (isoDateStr && /^\d{4}-\d{2}-\d{2}$/.test(isoDateStr)) {
      const parts = isoDateStr.split('-').map(Number);
      const utcDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
      return utcDate.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC'
      });
    }
    return new Date().toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function resolveTierFromCount(days, providedTier) {
    if (providedTier && STREAK_TIERS[providedTier]) return providedTier;
    if (days >= 100) return 'trophy';
    if (days >= 30) return 'crown';
    if (days >= 7) return 'flame';
    return 'sprout';
  }

  function renderLearningStreak(data) {
    const card = document.getElementById('streak-card');
    if (!card) return;

    const dateEl = document.getElementById('streak-date-text');
    const iconEl = document.getElementById('streak-icon');
    const countEl = document.getElementById('streak-count');
    const bestEl = document.getElementById('streak-best');
    const quoteEl = document.getElementById('streak-quote');

    const current = Math.max(1, Number(data && data.currentStreak) || 1);
    const longest = Math.max(current, Number(data && data.longestStreak) || current);
    const tierKey = resolveTierFromCount(current, data && data.tier);
    const tierMeta = STREAK_TIERS[tierKey] || STREAK_TIERS.sprout;
    const serverDate = (data && data.serverDate) ? String(data.serverDate) : getLocalDateString();
    const nextMilestone = (data && data.nextMilestone !== undefined)
      ? data.nextMilestone
      : (tierKey === 'sprout' ? 7 : tierKey === 'flame' ? 30 : tierKey === 'crown' ? 100 : null);

    card.setAttribute('data-streak-tier', tierKey);

    if (dateEl) {
      dateEl.setAttribute('datetime', serverDate);
      dateEl.textContent = formatDisplayDate(serverDate);
    }

    if (iconEl) {
      iconEl.setAttribute('data-tier', tierKey);
      iconEl.innerHTML = tierMeta.svg;
    }

    if (countEl) {
      countEl.textContent = formatStreakDays(current);
    }

    if (bestEl) {
      bestEl.textContent = 'Best: ' + formatStreakDays(longest);
      bestEl.hidden = false;
    }

    if (quoteEl) {
      quoteEl.textContent = tierMeta.quote;
    }

    // Tooltip with personal record and next tier milestone hint
    const tooltipParts = ['Best: ' + formatStreakDays(longest)];
    if (nextMilestone && tierMeta.nextName && nextMilestone > current) {
      const remaining = nextMilestone - current;
      tooltipParts.push(formatStreakDays(remaining) + ' to unlock ' + tierMeta.nextName);
    } else if (tierKey === 'trophy') {
      tooltipParts.push('Top tier unlocked');
    }
    card.setAttribute('title', tooltipParts.join(' · '));
  }

  function initLearningStreak() {
    const card = document.getElementById('streak-card');
    if (!card) return;

    // Immediately show real current date & default sprout badge while API loads
    const localDate = getLocalDateString();
    renderLearningStreak({
      currentStreak: 1,
      longestStreak: 1,
      totalActiveDays: 1,
      tier: 'sprout',
      nextMilestone: 7,
      serverDate: localDate
    });

    const token = localStorage.getItem('token');
    if (!token) return;

    fetch('/api/users/streak', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + token }
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Streak fetch failed: ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data && typeof data.currentStreak === 'number') {
          renderLearningStreak(data);
        }
      })
      .catch(function (err) {
        console.warn('Could not load learning streak:', err && err.message ? err.message : err);
      });
  }

  window.Lib95.home = window.Lib95.home || {};
  window.Lib95.home.renderLearningStreak = renderLearningStreak;

  window.addEventListener('DOMContentLoaded', initDashboard);

})();
