/**
 * File: settings-data.js
 * Mục đích: Lưu trữ dữ liệu giả lập (mock data) và cấu hình mặc định.
 * Định dạng giống phản hồi JSON từ API backend PHP để sau này dễ thay bằng fetch().
 */

(function () {
  // Tạo namespace Lib95 nếu chưa có, và thêm nhánh settings
  window.Lib95 = window.Lib95 || {};
  window.Lib95.settings = window.Lib95.settings || {};

  // Dữ liệu mock ban đầu dựa theo design
  const defaultData = {
    settings: {
      appearance: {
        theme: "light", // light, dark, auto
        accentColor: "blue",
        fontSize: "medium", // small, medium, large
        colors: {
          icons: null,
          sidebar: null,
          topbar: null,
          buttons: null,
          cards: null
        },
        useBackgroundImage: true,
        backgroundStyle: "default", // default, blurred, custom
        backgroundUrl: null,
        backgroundBlur: 0,
        backgroundOverlay: 0,
        solidBgHue: null,
        solidBgIntensity: 35
      },
      notifications: {
        lectureUpdates: true,
        assignmentReminders: true,
        communityActivity: false,
        productUpdates: true,
        frequency: "Immediately" // Immediately, Daily digest, Weekly digest, Never
      },
      privacy: {
        profileVisibility: "Members only", // Members only, Only me
        learningActivity: true,
        dataUsage: true
      },
      account: {
        twoFactor: false
      }
    },
    connectedAccounts: [
      { provider: "Google", email: "alex@gmail.com", connected: true }
    ],
    storage: {
      quotaBytes: 10 * 1024 * 1024 * 1024, // 10 GB
      items: [
        { key: "lecture", label: "Lecture videos", bytes: 1.2 * 1024 * 1024 * 1024 }, // 1.2 GB
        { key: "docs", label: "Documents", bytes: 0.6 * 1024 * 1024 * 1024 }, // 0.6 GB
        { key: "images", label: "Images", bytes: 0.4 * 1024 * 1024 * 1024 }, // 0.4 GB
        { key: "other", label: "Other", bytes: 0.2 * 1024 * 1024 * 1024 }  // 0.2 GB (cache)
      ]
    },
    faq: [
      {
        q: "How do I change my password?",
        a: "Go to the Account tab and click Change next to Password."
      },
      {
        q: "Can I watch lectures offline?",
        a: "Currently an internet connection is required to stream videos and sync your progress."
      },
      {
        q: "How do I reset my Quiz progress?",
        a: "Quiz history is preserved for accurate progress tracking, though you can retake any quiz anytime."
      },
      {
        q: "What is the 'Other' storage category?",
        a: "These are cached files that help the platform load faster. You can clear them under Data & Storage."
      },
      {
        q: "How do I report a technical bug?",
        a: "Please use Report a problem in Help & Support, or tag #bug in Study Mode."
      }
    ]
  };

  // Hàm xuất dữ liệu gốc
  window.Lib95.settings.data = {
    getDefault: function () {
      // Dùng parse/stringify để deep copy, tránh tham chiếu
      return JSON.parse(JSON.stringify(defaultData));
    }
  };
})();
