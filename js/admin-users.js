document.addEventListener("DOMContentLoaded", () => {
    // Inject Custom CSS cho Dropdown, nút Ban/Unban & Confirm Ban Modal (hỗ trợ Light & Dark mode)
    if (!document.getElementById("custom-dropdown-styles")) {
        const style = document.createElement("style");
        style.id = "custom-dropdown-styles";
        style.innerHTML = `
            .custom-select-wrapper {
                position: relative;
                width: 120px;
                text-align: left;
                user-select: none;
            }
            .custom-select-trigger {
                font-size: 12px;
                padding: 6px 12px;
                border-radius: 8px;
                border: 1.5px solid rgba(13, 110, 253, 0.2);
                background: rgba(13, 110, 253, 0.05);
                backdrop-filter: blur(10px);
                color: #0d6efd;
                font-weight: 700;
                cursor: pointer;
                display: flex;
                justify-content: space-between;
                align-items: center;
                transition: all 0.2s ease;
            }
            .custom-select-trigger:hover {
                background: rgba(13, 110, 253, 0.1);
                border-color: rgba(13, 110, 253, 0.4);
            }
            .custom-select-options {
                display: none;
                position: absolute;
                top: 110%;
                left: 0;
                right: 0;
                background: rgba(255, 255, 255, 0.95);
                backdrop-filter: blur(16px);
                -webkit-backdrop-filter: blur(16px);
                border-radius: 12px;
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
                border: 1px solid rgba(0, 0, 0, 0.08);
                z-index: 100;
                overflow: hidden;
                padding: 6px;
                animation: dropdownFadeIn 0.2s ease;
            }
            html[data-theme="dark"] .custom-select-options {
                background: rgba(15, 23, 42, 0.96);
                border-color: rgba(148, 163, 184, 0.22);
                box-shadow: 0 12px 32px rgba(0, 0, 0, 0.48);
            }
            @keyframes dropdownFadeIn {
                from { opacity: 0; transform: translateY(-5px); }
                to { opacity: 1; transform: translateY(0); }
            }
            .custom-option {
                font-size: 12px;
                padding: 8px 12px;
                border-radius: 8px;
                cursor: pointer;
                font-weight: 600;
                color: #475569;
                transition: background 0.2s, color 0.2s;
            }
            html[data-theme="dark"] .custom-option {
                color: #cbd5e1;
            }
            .custom-option:hover {
                background: #f1f5f9;
                color: #0d6efd;
            }
            html[data-theme="dark"] .custom-option:hover {
                background: rgba(59, 130, 246, 0.16);
                color: #60a5fa;
            }
            .custom-option.selected {
                background: rgba(13, 110, 253, 0.1);
                color: #0d6efd;
            }
            html[data-theme="dark"] .custom-option.selected {
                background: rgba(59, 130, 246, 0.22);
                color: #93c5fd;
            }

            /* Custom Global Filter Dropdown (All roles) */
            .cg-trigger:hover {
                background: rgba(255, 255, 255, 0.9) !important;
                border-color: #b5c9e3 !important;
            }
            .cg-opt:hover {
                background: #f1f5f9 !important;
                color: #0d6efd !important;
            }

            /* User Row Status & Ban Reason Hint */
            .user-status-cell {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 4px;
            }
            .status-pill-pending {
                display: inline-flex;
                align-items: center;
                padding: 4px 10px;
                border-radius: 999px;
                font-size: 11.5px;
                font-weight: 600;
                background: rgba(245, 158, 11, 0.16);
                color: #b45309;
                border: 1px solid rgba(245, 158, 11, 0.3);
            }
            html[data-theme="dark"] .status-pill-pending {
                color: #fcd34d;
                background: rgba(245, 158, 11, 0.18);
                border-color: rgba(251, 191, 36, 0.32);
            }
            .status-pill-setup {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 10px;
                border-radius: 999px;
                font-size: 11.5px;
                font-weight: 600;
                background: rgba(59, 130, 246, 0.14);
                color: #1d4ed8;
                border: 1px solid rgba(59, 130, 246, 0.32);
            }
            html[data-theme="dark"] .status-pill-setup {
                color: #93c5fd;
                background: rgba(59, 130, 246, 0.2);
                border-color: rgba(96, 165, 250, 0.38);
            }

            /* Add Members Modal */
            .admin-add-modal {
                max-width: 540px;
                border-color: rgba(37, 99, 235, 0.24);
            }
            html[data-theme="dark"] .admin-add-modal {
                border-color: rgba(96, 165, 250, 0.3);
            }
            .admin-add-modal-icon {
                width: 38px;
                height: 38px;
                flex: 0 0 38px;
                border-radius: 11px;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(37, 99, 235, 0.12);
                color: #2563eb;
                border: 1px solid rgba(37, 99, 235, 0.24);
            }
            html[data-theme="dark"] .admin-add-modal-icon {
                background: rgba(59, 130, 246, 0.2);
                color: #60a5fa;
                border-color: rgba(96, 165, 250, 0.34);
            }
            .admin-add-tabs {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 6px;
                padding: 4px;
                border-radius: 11px;
                background: rgba(148, 163, 184, 0.14);
                margin-bottom: 16px;
            }
            .admin-add-tab {
                border: none;
                border-radius: 8px;
                padding: 8px 12px;
                font-family: inherit;
                font-size: 13px;
                font-weight: 600;
                color: #475569;
                background: transparent;
                cursor: pointer;
                transition: all 0.16s ease;
            }
            .admin-add-tab.is-active {
                background: #ffffff;
                color: #1d4ed8;
                box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
            }
            html[data-theme="dark"] .admin-add-tab {
                color: #94a3b8;
            }
            html[data-theme="dark"] .admin-add-tab.is-active {
                background: rgba(30, 41, 59, 0.95);
                color: #60a5fa;
            }
            .admin-add-panel[hidden] {
                display: none !important;
            }
            .admin-add-row-2 {
                display: grid;
                grid-template-columns: 1.4fr 1fr;
                gap: 10px;
            }
            .admin-add-input {
                width: 100%;
                padding: 9px 12px;
                border-radius: 10px;
                border: 1.5px solid rgba(148, 163, 184, 0.35);
                background: rgba(255, 255, 255, 0.94);
                color: #0f172a;
                font-family: inherit;
                font-size: 13px;
                box-sizing: border-box;
            }
            .admin-add-input:focus {
                outline: none;
                border-color: #3b82f6;
                box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.16);
            }
            html[data-theme="dark"] .admin-add-input {
                background: rgba(15, 23, 42, 0.85);
                border-color: rgba(148, 163, 184, 0.28);
                color: #f1f5f9;
            }
            .admin-add-textarea {
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-size: 12.5px;
                min-height: 124px;
            }
            .admin-add-textarea:focus {
                border-color: #3b82f6;
                box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.16);
            }
            .admin-add-checkbox {
                display: flex;
                align-items: center;
                gap: 9px;
                font-size: 13px;
                color: #334155;
                margin: 4px 0 14px;
                cursor: pointer;
                user-select: none;
            }
            .admin-add-checkbox input {
                width: 16px;
                height: 16px;
                accent-color: #2563eb;
                cursor: pointer;
            }
            html[data-theme="dark"] .admin-add-checkbox {
                color: #cbd5e1;
            }
            .admin-add-btn-primary {
                padding: 9px 18px;
                border-radius: 10px;
                border: none;
                background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
                color: #ffffff;
                font-size: 13px;
                font-weight: 700;
                cursor: pointer;
                box-shadow: 0 6px 16px rgba(37, 99, 235, 0.26);
                transition: transform 0.14s ease, opacity 0.16s ease;
            }
            .admin-add-btn-primary:hover:not(:disabled) {
                transform: translateY(-1px);
            }
            .admin-add-btn-primary:disabled {
                opacity: 0.65;
                cursor: not-allowed;
            }
            .admin-add-result {
                margin: 0 0 12px;
                padding: 12px 14px;
                border-radius: 12px;
                background: rgba(248, 250, 252, 0.95);
                border: 1px solid rgba(148, 163, 184, 0.28);
                font-size: 12.5px;
                max-height: 190px;
                overflow-y: auto;
            }
            html[data-theme="dark"] .admin-add-result {
                background: rgba(30, 41, 59, 0.8);
                border-color: rgba(148, 163, 184, 0.24);
            }
            .admin-add-result-stats {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-bottom: 8px;
            }
            .admin-add-stat {
                padding: 3px 10px;
                border-radius: 999px;
                font-weight: 700;
                font-size: 11.5px;
            }
            .admin-add-stat--created { background: rgba(16, 185, 129, 0.15); color: #047857; }
            .admin-add-stat--skipped { background: rgba(245, 158, 11, 0.16); color: #b45309; }
            .admin-add-stat--invalid { background: rgba(239, 68, 68, 0.14); color: #b91c1c; }
            html[data-theme="dark"] .admin-add-stat--created { color: #6ee7b7; }
            html[data-theme="dark"] .admin-add-stat--skipped { color: #fcd34d; }
            html[data-theme="dark"] .admin-add-stat--invalid { color: #fca5a5; }
            .admin-add-result-list {
                margin: 4px 0 0;
                padding-left: 18px;
                line-height: 1.5;
                color: #475569;
            }
            html[data-theme="dark"] .admin-add-result-list {
                color: #cbd5e1;
            }
            .status-pill-banned {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 10px;
                border-radius: 999px;
                font-size: 11.5px;
                font-weight: 700;
                background: rgba(239, 68, 68, 0.14);
                color: #b91c1c;
                border: 1px solid rgba(239, 68, 68, 0.32);
                cursor: help;
            }
            html[data-theme="dark"] .status-pill-banned {
                color: #fca5a5;
                background: rgba(239, 68, 68, 0.2);
                border-color: rgba(248, 113, 113, 0.38);
            }
            .user-ban-reason-hint {
                max-width: 180px;
                font-size: 11px;
                line-height: 1.3;
                color: #991b1b;
                opacity: 0.85;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                cursor: help;
            }
            html[data-theme="dark"] .user-ban-reason-hint {
                color: #fda4af;
            }

            /* User Row Action Buttons */
            .user-actions-group {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                white-space: nowrap;
                flex-wrap: nowrap;
            }
            .btn-user-action {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 5px;
                padding: 5px 12px;
                border-radius: 8px;
                font-size: 12px;
                font-weight: 700;
                cursor: pointer;
                transition: transform 0.14s ease, background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
                backdrop-filter: blur(6px);
                line-height: 1.3;
            }
            .btn-user-action:disabled {
                opacity: 0.6;
                cursor: not-allowed;
                transform: none !important;
            }
            .btn-user-approve {
                background: rgba(16, 185, 129, 0.14);
                color: #047857;
                border: 1.5px solid rgba(16, 185, 129, 0.35);
            }
            .btn-user-approve:hover:not(:disabled) {
                background: rgba(16, 185, 129, 0.24);
                border-color: rgba(16, 185, 129, 0.55);
                transform: translateY(-1px);
            }
            html[data-theme="dark"] .btn-user-approve {
                color: #6ee7b7;
                background: rgba(16, 185, 129, 0.18);
                border-color: rgba(52, 211, 153, 0.35);
            }
            .btn-user-ban {
                background: rgba(239, 68, 68, 0.13);
                color: #dc2626;
                border: 1.5px solid rgba(239, 68, 68, 0.34);
            }
            .btn-user-ban:hover:not(:disabled) {
                background: #dc2626;
                color: #ffffff;
                border-color: #dc2626;
                box-shadow: 0 4px 12px rgba(220, 38, 38, 0.26);
                transform: translateY(-1px);
            }
            html[data-theme="dark"] .btn-user-ban {
                color: #fca5a5;
                background: rgba(239, 68, 68, 0.18);
                border-color: rgba(248, 113, 113, 0.38);
            }
            html[data-theme="dark"] .btn-user-ban:hover:not(:disabled) {
                background: #dc2626;
                color: #ffffff;
                border-color: #ef4444;
            }
            .btn-user-unban {
                background: rgba(16, 185, 129, 0.14);
                color: #059669;
                border: 1.5px solid rgba(16, 185, 129, 0.36);
            }
            .btn-user-unban:hover:not(:disabled) {
                background: #059669;
                color: #ffffff;
                border-color: #059669;
                box-shadow: 0 4px 12px rgba(5, 150, 105, 0.26);
                transform: translateY(-1px);
            }
            html[data-theme="dark"] .btn-user-unban {
                color: #6ee7b7;
                background: rgba(16, 185, 129, 0.18);
                border-color: rgba(52, 211, 153, 0.4);
            }
            html[data-theme="dark"] .btn-user-unban:hover:not(:disabled) {
                background: #059669;
                color: #ffffff;
                border-color: #10b981;
            }
            .btn-user-delete {
                background: rgba(185, 28, 28, 0.12);
                color: #b91c1c;
                border: 1.5px solid rgba(185, 28, 28, 0.42);
            }
            .btn-user-delete:hover:not(:disabled) {
                background: #b91c1c;
                color: #ffffff;
                border-color: #b91c1c;
                box-shadow: 0 4px 12px rgba(185, 28, 28, 0.3);
                transform: translateY(-1px);
            }
            html[data-theme="dark"] .btn-user-delete {
                color: #fca5a5;
                background: rgba(185, 28, 28, 0.22);
                border-color: rgba(248, 113, 113, 0.46);
            }
            html[data-theme="dark"] .btn-user-delete:hover:not(:disabled) {
                background: #dc2626;
                color: #ffffff;
                border-color: #ef4444;
            }
            .admin-delete-modal {
                border-color: rgba(220, 38, 38, 0.36);
            }
            html[data-theme="dark"] .admin-delete-modal {
                border-color: rgba(248, 113, 113, 0.45);
            }
            .admin-delete-modal-icon {
                background: rgba(220, 38, 38, 0.16);
                color: #b91c1c;
                border-color: rgba(220, 38, 38, 0.34);
            }
            html[data-theme="dark"] .admin-delete-modal-icon {
                background: rgba(220, 38, 38, 0.28);
                color: #fecaca;
                border-color: rgba(248, 113, 113, 0.44);
            }
            .admin-delete-ban-reason {
                margin: -6px 0 14px;
                padding: 10px 12px;
                border-radius: 10px;
                font-size: 12.5px;
                line-height: 1.45;
                background: rgba(248, 250, 252, 0.9);
                border: 1px solid rgba(148, 163, 184, 0.26);
                color: #334155;
            }
            .admin-delete-ban-reason strong {
                color: #0f172a;
                margin-right: 4px;
            }
            html[data-theme="dark"] .admin-delete-ban-reason {
                background: rgba(30, 41, 59, 0.72);
                border-color: rgba(148, 163, 184, 0.22);
                color: #cbd5e1;
            }
            html[data-theme="dark"] .admin-delete-ban-reason strong {
                color: #f8fafc;
            }
            .admin-delete-warning-box {
                padding: 12px 14px;
                border-radius: 11px;
                margin-bottom: 14px;
                font-size: 12.5px;
                line-height: 1.5;
                font-weight: 500;
                background: rgba(239, 68, 68, 0.1);
                border: 1px solid rgba(239, 68, 68, 0.28);
                color: #991b1b;
            }
            html[data-theme="dark"] .admin-delete-warning-box {
                background: rgba(239, 68, 68, 0.16);
                border-color: rgba(248, 113, 113, 0.34);
                color: #fecaca;
            }
            .admin-delete-btn-confirm {
                background: linear-gradient(135deg, #b91c1c 0%, #dc2626 100%);
                box-shadow: 0 6px 16px rgba(185, 28, 28, 0.32);
            }
            .admin-delete-btn-confirm:hover:not(:disabled) {
                box-shadow: 0 9px 22px rgba(185, 28, 28, 0.42);
            }

            /* Confirm Ban Modal */
            .admin-ban-modal-overlay {
                position: fixed;
                inset: 0;
                z-index: 1200;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
                background: rgba(15, 23, 42, 0.48);
                backdrop-filter: blur(8px);
                -webkit-backdrop-filter: blur(8px);
            }
            .admin-ban-modal-overlay[hidden] {
                display: none !important;
            }
            html[data-theme="dark"] .admin-ban-modal-overlay {
                background: rgba(2, 6, 23, 0.72);
            }
            .admin-ban-modal {
                width: 100%;
                max-width: 470px;
                max-height: 88vh;
                padding: 0;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                border-radius: 18px;
                background: #ffffff;
                border: 1px solid rgba(15, 23, 42, 0.08);
                box-shadow: 0 24px 56px rgba(15, 23, 42, 0.22);
                color: #0f172a;
                animation: dropdownFadeIn 0.2s ease;
            }
            html[data-theme="dark"] .admin-ban-modal {
                background: #0f172a;
                border-color: rgba(148, 163, 184, 0.2);
                box-shadow: 0 26px 64px rgba(0, 0, 0, 0.56);
                color: #f1f5f9;
            }
            .admin-ban-modal-head {
                flex-shrink: 0;
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 12px;
                padding: 20px 24px 14px;
                margin-bottom: 0;
                border-bottom: 1px solid rgba(15, 23, 42, 0.08);
            }
            html[data-theme="dark"] .admin-ban-modal-head {
                border-bottom-color: rgba(255, 255, 255, 0.08);
            }
            .admin-ban-modal-body {
                flex: 1 1 auto;
                overflow-y: auto;
                overflow-x: hidden;
                overscroll-behavior: contain;
                padding: 16px 24px;
            }
            .admin-ban-modal-head-left {
                display: flex;
                align-items: flex-start;
                gap: 12px;
            }
            .admin-ban-modal-icon {
                width: 38px;
                height: 38px;
                flex: 0 0 38px;
                border-radius: 11px;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(239, 68, 68, 0.13);
                color: #dc2626;
                border: 1px solid rgba(239, 68, 68, 0.25);
            }
            html[data-theme="dark"] .admin-ban-modal-icon {
                color: #fca5a5;
                background: rgba(239, 68, 68, 0.22);
                border-color: rgba(248, 113, 113, 0.35);
            }
            .admin-ban-modal-title {
                margin: 0 0 3px;
                font-size: 16px;
                font-weight: 800;
                color: inherit;
            }
            .admin-ban-modal-sub {
                margin: 0;
                font-size: 12.5px;
                color: #64748b;
                line-height: 1.4;
            }
            html[data-theme="dark"] .admin-ban-modal-sub {
                color: #94a3b8;
            }
            .admin-ban-modal-close {
                width: 30px;
                height: 30px;
                border: 0;
                border-radius: 8px;
                background: transparent;
                color: #64748b;
                font-size: 15px;
                cursor: pointer;
                display: grid;
                place-items: center;
                flex: 0 0 auto;
            }
            .admin-ban-modal-close:hover {
                background: rgba(148, 163, 184, 0.16);
                color: #0f172a;
            }
            html[data-theme="dark"] .admin-ban-modal-close:hover {
                color: #f8fafc;
            }
            .admin-ban-target {
                display: flex;
                align-items: center;
                gap: 12px;
                padding: 12px 14px;
                border-radius: 12px;
                margin-bottom: 16px;
                background: rgba(248, 250, 252, 0.9);
                border: 1px solid rgba(148, 163, 184, 0.24);
            }
            html[data-theme="dark"] .admin-ban-target {
                background: rgba(30, 41, 59, 0.72);
                border-color: rgba(148, 163, 184, 0.2);
            }
            .admin-ban-target-avatar {
                width: 38px;
                height: 38px;
                border-radius: 50%;
                flex: 0 0 38px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-weight: 800;
                font-size: 14px;
                color: #ffffff;
                background: linear-gradient(135deg, #3b82f6, #1d4ed8);
                background-size: cover;
                background-position: center;
            }
            .admin-ban-target-meta {
                min-width: 0;
                flex: 1;
            }
            .admin-ban-target-name {
                font-size: 13.5px;
                font-weight: 700;
                color: inherit;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .admin-ban-target-email {
                font-size: 12px;
                color: #64748b;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            html[data-theme="dark"] .admin-ban-target-email {
                color: #94a3b8;
            }
            .admin-ban-target-role {
                font-size: 11px;
                font-weight: 700;
                padding: 3px 9px;
                border-radius: 999px;
                background: rgba(37, 99, 235, 0.12);
                color: #1d4ed8;
                text-transform: capitalize;
            }
            html[data-theme="dark"] .admin-ban-target-role {
                background: rgba(59, 130, 246, 0.22);
                color: #93c5fd;
            }
            .admin-ban-field {
                margin-bottom: 14px;
            }
            .admin-ban-label {
                display: block;
                font-size: 12.5px;
                font-weight: 700;
                margin-bottom: 8px;
                color: inherit;
            }
            .admin-ban-presets {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin-bottom: 10px;
            }
            .admin-ban-preset-tag {
                padding: 5px 10px;
                border-radius: 999px;
                font-size: 11.5px;
                font-weight: 600;
                border: 1px solid rgba(148, 163, 184, 0.35);
                background: rgba(248, 250, 252, 0.9);
                color: #334155;
                cursor: pointer;
                transition: all 0.15s ease;
            }
            .admin-ban-preset-tag:hover {
                border-color: rgba(239, 68, 68, 0.45);
                color: #dc2626;
                background: rgba(239, 68, 68, 0.08);
            }
            .admin-ban-preset-tag.is-selected {
                background: rgba(239, 68, 68, 0.15);
                border-color: #dc2626;
                color: #b91c1c;
            }
            html[data-theme="dark"] .admin-ban-preset-tag {
                background: rgba(30, 41, 59, 0.85);
                border-color: rgba(148, 163, 184, 0.26);
                color: #cbd5e1;
            }
            html[data-theme="dark"] .admin-ban-preset-tag:hover,
            html[data-theme="dark"] .admin-ban-preset-tag.is-selected {
                background: rgba(239, 68, 68, 0.22);
                border-color: #f87171;
                color: #fca5a5;
            }
            .admin-ban-textarea {
                width: 100%;
                padding: 10px 12px;
                border-radius: 10px;
                border: 1.5px solid rgba(148, 163, 184, 0.35);
                background: rgba(255, 255, 255, 0.92);
                color: #0f172a;
                font-family: inherit;
                font-size: 13px;
                line-height: 1.45;
                resize: vertical;
                min-height: 78px;
                box-sizing: border-box;
                transition: border-color 0.16s ease, box-shadow 0.16s ease;
            }
            .admin-ban-textarea:focus {
                outline: none;
                border-color: #ef4444;
                box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.16);
            }
            html[data-theme="dark"] .admin-ban-textarea {
                background: rgba(15, 23, 42, 0.85);
                border-color: rgba(148, 163, 184, 0.28);
                color: #f1f5f9;
            }
            .admin-ban-meta {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin-top: 6px;
                font-size: 11.5px;
                color: #64748b;
            }
            html[data-theme="dark"] .admin-ban-meta {
                color: #94a3b8;
            }
            .admin-ban-error {
                margin: 0 0 12px;
                padding: 9px 12px;
                border-radius: 9px;
                font-size: 12.5px;
                font-weight: 600;
                background: rgba(239, 68, 68, 0.12);
                color: #b91c1c;
                border: 1px solid rgba(239, 68, 68, 0.28);
            }
            html[data-theme="dark"] .admin-ban-error {
                color: #fca5a5;
                background: rgba(239, 68, 68, 0.2);
            }
            .admin-ban-modal-actions {
                flex-shrink: 0;
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 10px;
                padding: 14px 24px;
                margin-top: 0;
                border-top: 1px solid rgba(15, 23, 42, 0.08);
                background: #f8fafc;
            }
            html[data-theme="dark"] .admin-ban-modal-actions {
                border-top-color: rgba(255, 255, 255, 0.08);
                background: rgba(15, 23, 42, 0.92);
            }
                margin-top: 16px;
            }
            .admin-ban-btn-cancel {
                padding: 9px 16px;
                border-radius: 10px;
                border: 1px solid rgba(148, 163, 184, 0.35);
                background: rgba(248, 250, 252, 0.85);
                color: #334155;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
            }
            .admin-ban-btn-cancel:hover {
                background: #e2e8f0;
            }
            html[data-theme="dark"] .admin-ban-btn-cancel {
                background: rgba(30, 41, 59, 0.85);
                border-color: rgba(148, 163, 184, 0.28);
                color: #e2e8f0;
            }
            html[data-theme="dark"] .admin-ban-btn-cancel:hover {
                background: rgba(51, 65, 85, 0.9);
            }
            .admin-ban-btn-confirm {
                padding: 9px 18px;
                border-radius: 10px;
                border: none;
                background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%);
                color: #ffffff;
                font-size: 13px;
                font-weight: 700;
                cursor: pointer;
                box-shadow: 0 6px 16px rgba(220, 38, 38, 0.28);
                transition: transform 0.14s ease, box-shadow 0.16s ease, opacity 0.16s ease;
            }
            .admin-ban-btn-confirm:hover:not(:disabled) {
                transform: translateY(-1px);
                box-shadow: 0 9px 22px rgba(220, 38, 38, 0.36);
            }
            .admin-ban-btn-confirm:disabled {
                opacity: 0.65;
                cursor: not-allowed;
            }

            /* Toast thông báo mượt trong trang User Management */
            .admin-users-toast {
                position: fixed;
                right: 22px;
                bottom: 22px;
                z-index: 1500;
                max-width: 360px;
                padding: 12px 16px;
                border-radius: 12px;
                font-size: 13px;
                font-weight: 600;
                color: #ffffff;
                background: rgba(15, 23, 42, 0.92);
                border: 1px solid rgba(255, 255, 255, 0.16);
                box-shadow: 0 12px 32px rgba(15, 23, 42, 0.28);
                backdrop-filter: blur(12px);
                animation: dropdownFadeIn 0.2s ease;
            }
            .admin-users-toast.is-success {
                background: rgba(5, 150, 105, 0.94);
            }
            .admin-users-toast.is-danger {
                background: rgba(220, 38, 38, 0.94);
            }
        `;
        document.head.appendChild(style);
    }

    const tbody = document.getElementById("admin-users-tbody");
    if (!tbody) return;

    const ROLE_WEIGHT = { owner: 5, admin: 4, staff: 3, developer: 2, member: 1 };

    let currentUser = null;
    let allUsersData = [];
    let currentGlobalFilter = 'all';
    let currentSearchQuery = '';
    let pendingBanTarget = null;
    let banSubmitBusy = false;
    let pendingDeleteTarget = null;
    let deleteSubmitBusy = false;

    try {
        currentUser = JSON.parse(localStorage.getItem('user'));
    } catch (e) {}

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatShortDate(raw) {
        if (!raw) return '';
        const d = new Date(raw);
        if (isNaN(d.getTime())) return String(raw);
        try {
            return d.toLocaleString('en-US', {
                month: 'short',
                day: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch (e) {
            return String(raw);
        }
    }

    function showToast(message, variant) {
        const prev = document.getElementById('admin-users-toast');
        if (prev) prev.remove();
        const toast = document.createElement('div');
        toast.id = 'admin-users-toast';
        toast.className = 'admin-users-toast' + (variant ? ' is-' + variant : '');
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            if (toast.parentNode) toast.remove();
        }, 3400);
    }

    function canManageUser(targetUser) {
        if (!currentUser || !targetUser) return false;
        const canChangeRoleGlobal = currentUser.role === 'admin' || currentUser.role === 'owner';
        if (!canChangeRoleGlobal) return false;
        if (String(currentUser.id) === String(targetUser.id)) return false;
        const isInternalAccount = targetUser.username && targetUser.username.endsWith('@internal.edu.vn');
        if (isInternalAccount) return false;
        const myWeight = ROLE_WEIGHT[currentUser.role] || 0;
        const targetWeight = ROLE_WEIGHT[targetUser.role || 'member'] || 1;
        return myWeight > targetWeight;
    }

    function canDeleteBannedUser(targetUser) {
        if (!targetUser || targetUser.status !== 'banned') return false;
        if (targetUser.role === 'owner') return false;
        return canManageUser(targetUser);
    }

    async function loadUsers() {
        const token = localStorage.getItem("token");
        if (!token) {
            tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;color:red;'>Error: Token not found! Please log in again.</td></tr>";
            return;
        }

        try {
            if (allUsersData.length === 0) {
                tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;'>Loading data...</td></tr>";
            }

            const res = await fetch("/api/admin/users", {
                headers: { "Authorization": "Bearer " + token }
            });

            const text = await res.text();
            let data;
            try {
                data = JSON.parse(text);
            } catch (e) {
                tbody.innerHTML = "<tr><td colspan='6' style='text-align:left;color:red; font-size:0.9em; padding:10px;'>Error: Server did not return JSON!</td></tr>";
                return;
            }

            if (res.ok) {
                allUsersData = data.users || [];
                applyFilters();
            } else {
                tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;color:red;'>API Error: " + escapeHtml(data.error || res.statusText) + "</td></tr>";
            }
        } catch (e) {
            tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;color:red;'>Server connection error: " + escapeHtml(e.message) + "</td></tr>";
        }
    }

    function applyFilters() {
        let filtered = allUsersData;
        if (currentGlobalFilter !== "all") {
            filtered = filtered.filter(u => (u.role || 'member') === currentGlobalFilter);
        }
        if (currentSearchQuery) {
            const q = currentSearchQuery.toLowerCase();
            filtered = filtered.filter(u => {
                const name = (u.full_name || '').toLowerCase();
                const username = (u.username || '').toLowerCase();
                const isPendingSetup = u.status === 'active' && (u.password_set === 0 || u.password_set === false || u.has_password === 0);
                const status = isPendingSetup ? 'pending setup' : (u.status || '').toLowerCase();
                return name.includes(q) || username.includes(q) || status.includes(q);
            });
        }
        renderUsers(filtered);
    }

    function renderUsers(users) {
        try {
            tbody.innerHTML = "";

            const countSpan = document.querySelector('.users-panel .table-footer span');
            if (countSpan) {
                countSpan.textContent = 'Displaying ' + (users ? users.length : 0) + ' members';
            }
            const pagination = document.querySelector('.users-panel .table-footer .pagination');
            if (pagination) {
                pagination.style.display = (users && users.length > 8) ? 'flex' : 'none';
            }

            if (!users || users.length === 0) {
                tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;'>No matching users found.</td></tr>";
                return;
            }

            const myWeight = ROLE_WEIGHT[currentUser ? currentUser.role : ''] || 0;

            users.forEach((u, index) => {
                const tr = document.createElement("tr");
                const rawName = u.full_name || (u.username ? u.username.split('@')[0] : "Unknown");
                const safeName = escapeHtml(rawName);
                const safeEmail = escapeHtml(u.username || '');
                const initials = escapeHtml(rawName.charAt(0).toUpperCase());

                let avatarHtml = '';
                if (u.avatar_url) {
                    const safeAvatar = escapeHtml(u.avatar_url);
                    avatarHtml = `<div style="width: 32px; height: 32px; border-radius: 50%; background-image: url('${safeAvatar}'); background-size: cover; background-position: center;"></div>`;
                } else {
                    const colorClass = ['avatar-one', 'avatar-two', 'avatar-three', 'avatar-four'][index % 4];
                    avatarHtml = `<i class="person-avatar ${colorClass}">${initials}</i>`;
                }

                const isInternalAccount = u.username && u.username.endsWith('@internal.edu.vn');
                const canChangeThisUser = canManageUser(u);
                const isSelf = currentUser && String(u.id) === String(currentUser.id);

                let statusHtml = '';
                let actionHtml = '';
                let roleDisplayHtml = '';

                const rText = (u.role || 'member').charAt(0).toUpperCase() + (u.role || 'member').slice(1);

                if (u.status === 'pending') {
                    statusHtml = `<span class="status-pill-pending">Pending</span>`;

                    if (canChangeThisUser) {
                        actionHtml = `
                            <div class="user-actions-group">
                                <button type="button" class="btn-user-action btn-user-approve btn-approve" data-id="${u.id}">Approve</button>
                                <button type="button" class="btn-user-action btn-user-ban" data-id="${u.id}">Ban</button>
                            </div>
                        `;
                    } else if (isSelf) {
                        actionHtml = `<span class="admin-status-you">(You)</span>`;
                    } else {
                        actionHtml = `<span class="admin-status-muted">No permission</span>`;
                    }

                    roleDisplayHtml = `<span style="font-weight: 600; color: #475569;">${escapeHtml(rText)}</span>`;
                } else if (u.status === 'active') {
                    const isPendingSetup = u.password_set === 0 || u.password_set === false || u.has_password === 0;
                    statusHtml = isPendingSetup
                        ? `<span class="status-pill-setup" title="Account provisioned by Admin; awaiting first-time password setup via Email OTP">Pending Setup</span>`
                        : `<span class="status active">Active</span>`;

                    if (canChangeThisUser) {
                        let optionsHtml = '';
                        ['member', 'developer', 'staff', 'admin', 'owner'].forEach(r => {
                            if (ROLE_WEIGHT[r] < myWeight) {
                                const isSel = (u.role || 'member') === r ? 'selected' : '';
                                const rName = r.charAt(0).toUpperCase() + r.slice(1);
                                optionsHtml += `<div class="custom-option ${isSel}" data-value="${r}" data-id="${u.id}">${rName}</div>`;
                            }
                        });
                        roleDisplayHtml = `
                            <div class="custom-select-wrapper">
                                <div class="custom-select-trigger">
                                    <span>${escapeHtml(rText)}</span>
                                    <span style="font-size: 0.7em; margin-left: 8px;">▼</span>
                                </div>
                                <div class="custom-select-options">
                                    ${optionsHtml}
                                </div>
                            </div>
                        `;
                        actionHtml = `
                            <div class="user-actions-group">
                                <button type="button" class="btn-user-action btn-user-ban" data-id="${u.id}" title="Ban this account">Ban</button>
                            </div>
                        `;
                    } else {
                        if (isInternalAccount) {
                            roleDisplayHtml = `<span class="internal-role-badge"><img src="../../assets/icon/Better_Icon/lock.png" alt="Lock" style="width: 14px; height: 14px; margin-right: 6px;">${escapeHtml(rText)}</span>`;
                        } else {
                            roleDisplayHtml = `<span style="font-weight: 600; color: #475569;">${escapeHtml(rText)}</span>`;
                        }

                        actionHtml = isSelf
                            ? `<span class="admin-status-you">(You)</span>`
                            : `<span class="admin-status-muted">-</span>`;
                    }
                } else {
                    // Trạng thái Banned: hiển thị badge + tooltip & chú thích lý do ban nếu có
                    const reasonText = (u.ban_reason && String(u.ban_reason).trim()) ? String(u.ban_reason).trim() : '';
                    const timeStr = u.banned_at ? formatShortDate(u.banned_at) : '';
                    const tooltipParts = [];
                    tooltipParts.push('Reason: ' + (reasonText || 'No reason provided'));
                    if (timeStr) tooltipParts.push('Banned at: ' + timeStr);
                    const safeTooltip = escapeHtml(tooltipParts.join(' | '));

                    statusHtml = `
                        <div class="user-status-cell">
                            <span class="status-pill-banned" title="${safeTooltip}">Banned</span>
                            ${reasonText ? `<span class="user-ban-reason-hint" title="${safeTooltip}">${escapeHtml(reasonText)}</span>` : ''}
                        </div>
                    `;
                    roleDisplayHtml = `<span style="font-weight: 600; color: #475569;">${escapeHtml(rText)}</span>`;

                    if (canChangeThisUser) {
                        const showDelete = canDeleteBannedUser(u);
                        const deleteBtnHtml = showDelete
                            ? `<button type="button" class="btn-user-action btn-user-delete" data-id="${u.id}" title="Permanently delete account" aria-label="Permanently delete ${safeName}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>Delete</button>`
                            : '';
                        actionHtml = `
                            <div class="user-actions-group">
                                <button type="button" class="btn-user-action btn-user-unban" data-id="${u.id}" title="${safeTooltip}">Unban</button>
                                ${deleteBtnHtml}
                            </div>
                        `;
                    } else if (isSelf) {
                        actionHtml = `<span class="admin-status-you">(You)</span>`;
                    } else {
                        actionHtml = `<span class="admin-status-muted">-</span>`;
                    }
                }

                tr.innerHTML = `
                    <td>${avatarHtml}</td>
                    <td><strong>${safeName}</strong></td>
                    <td>${safeEmail}</td>
                    <td>${roleDisplayHtml}</td>
                    <td>${statusHtml}</td>
                    <td>${actionHtml}</td>
                `;
                tbody.appendChild(tr);
            });
        } catch (err) {
            tbody.innerHTML = "<tr><td colspan='6' style='text-align:center;color:red;'>Render error (JS Error): " + escapeHtml(err.message) + "</td></tr>";
        }
    }

    // === CONFIRM BAN MODAL CONTROLS ===
    const banModalOverlay = document.getElementById('admin-ban-modal-overlay');
    const banModalClose = document.getElementById('admin-ban-modal-close');
    const banModalCancel = document.getElementById('admin-ban-cancel-btn');
    const banModalConfirm = document.getElementById('admin-ban-confirm-btn');
    const banModalTarget = document.getElementById('admin-ban-target-info');
    const banReasonInput = document.getElementById('admin-ban-reason-input');
    const banCharCount = document.getElementById('admin-ban-char-count');
    const banModalError = document.getElementById('admin-ban-modal-error');
    const banPresetTags = document.querySelectorAll('.admin-ban-preset-tag');

    function updateReasonCounter() {
        if (!banReasonInput || !banCharCount) return;
        const len = banReasonInput.value.length;
        banCharCount.textContent = len + ' / 500';
        banPresetTags.forEach(tag => {
            tag.classList.toggle('is-selected', tag.getAttribute('data-reason') === banReasonInput.value.trim());
        });
    }

    function openBanModal(user) {
        if (!user || !banModalOverlay) return;
        pendingBanTarget = user;

        const displayName = user.full_name || (user.username ? user.username.split('@')[0] : 'Unknown');
        const initial = displayName.charAt(0).toUpperCase();
        const roleLabel = (user.role || 'member');

        if (banModalTarget) {
            const avatarStyle = user.avatar_url
                ? `style="background-image:url('${escapeHtml(user.avatar_url)}');"`
                : '';
            const avatarContent = user.avatar_url ? '' : escapeHtml(initial);
            banModalTarget.innerHTML = `
                <div class="admin-ban-target-avatar" ${avatarStyle}>${avatarContent}</div>
                <div class="admin-ban-target-meta">
                    <div class="admin-ban-target-name">${escapeHtml(displayName)}</div>
                    <div class="admin-ban-target-email">${escapeHtml(user.username || '')}</div>
                </div>
                <span class="admin-ban-target-role">${escapeHtml(roleLabel)}</span>
            `;
        }

        if (banReasonInput) {
            banReasonInput.value = '';
            updateReasonCounter();
        }
        if (banModalError) {
            banModalError.hidden = true;
            banModalError.textContent = '';
        }
        if (banModalConfirm) {
            banModalConfirm.disabled = false;
            banModalConfirm.textContent = 'Confirm Ban';
        }

        banModalOverlay.hidden = false;
        setTimeout(() => {
            if (banReasonInput) banReasonInput.focus();
        }, 30);
    }

    function closeBanModal() {
        if (banSubmitBusy) return;
        pendingBanTarget = null;
        if (banModalOverlay) banModalOverlay.hidden = true;
    }

    banPresetTags.forEach(tag => {
        tag.addEventListener('click', () => {
            if (!banReasonInput) return;
            const preset = tag.getAttribute('data-reason') || '';
            banReasonInput.value = (banReasonInput.value.trim() === preset) ? '' : preset;
            updateReasonCounter();
            banReasonInput.focus();
        });
    });

    if (banReasonInput) {
        banReasonInput.addEventListener('input', updateReasonCounter);
    }
    if (banModalClose) banModalClose.addEventListener('click', closeBanModal);
    if (banModalCancel) banModalCancel.addEventListener('click', closeBanModal);
    if (banModalOverlay) {
        banModalOverlay.addEventListener('click', (e) => {
            if (e.target === banModalOverlay) closeBanModal();
        });
    }

    // === CONFIRM PERMANENT DELETION MODAL CONTROLS ===
    const deleteModalOverlay = document.getElementById('admin-delete-modal-overlay');
    const deleteModalClose = document.getElementById('admin-delete-modal-close');
    const deleteModalCancel = document.getElementById('admin-delete-cancel-btn');
    const deleteModalConfirm = document.getElementById('admin-delete-confirm-btn');
    const deleteModalTarget = document.getElementById('admin-delete-target-info');
    const deleteBanReasonBox = document.getElementById('admin-delete-ban-reason');
    const deleteModalError = document.getElementById('admin-delete-modal-error');

    function openDeleteModal(user) {
        if (!user || !deleteModalOverlay) return;
        pendingDeleteTarget = user;

        const displayName = user.full_name || (user.username ? user.username.split('@')[0] : 'Unknown');
        const initial = displayName.charAt(0).toUpperCase();
        const roleLabel = user.role || 'member';

        if (deleteModalTarget) {
            const avatarStyle = user.avatar_url
                ? `style="background-image:url('${escapeHtml(user.avatar_url)}');"`
                : '';
            const avatarContent = user.avatar_url ? '' : escapeHtml(initial);
            deleteModalTarget.innerHTML = `
                <div class="admin-ban-target-avatar" ${avatarStyle}>${avatarContent}</div>
                <div class="admin-ban-target-meta">
                    <div class="admin-ban-target-name">${escapeHtml(displayName)}</div>
                    <div class="admin-ban-target-email">${escapeHtml(user.username || '')}</div>
                </div>
                <span class="admin-ban-target-role">${escapeHtml(roleLabel)}</span>
            `;
        }

        if (deleteBanReasonBox) {
            const reasonText = (user.ban_reason && String(user.ban_reason).trim())
                ? String(user.ban_reason).trim()
                : '';
            if (reasonText) {
                deleteBanReasonBox.innerHTML = `<strong>Ban reason:</strong> ${escapeHtml(reasonText)}`;
                deleteBanReasonBox.hidden = false;
            } else {
                deleteBanReasonBox.innerHTML = '';
                deleteBanReasonBox.hidden = true;
            }
        }

        if (deleteModalError) {
            deleteModalError.hidden = true;
            deleteModalError.textContent = '';
        }

        if (deleteModalConfirm) {
            deleteModalConfirm.disabled = false;
            deleteModalConfirm.textContent = 'Delete Permanently';
        }
        if (deleteModalCancel) deleteModalCancel.disabled = false;
        if (deleteModalClose) deleteModalClose.disabled = false;

        deleteModalOverlay.hidden = false;
        setTimeout(() => {
            if (deleteModalCancel) deleteModalCancel.focus();
        }, 30);
    }

    function closeDeleteModal() {
        if (deleteSubmitBusy) return;
        pendingDeleteTarget = null;
        if (deleteModalOverlay) deleteModalOverlay.hidden = true;
    }

    if (deleteModalClose) deleteModalClose.addEventListener('click', closeDeleteModal);
    if (deleteModalCancel) deleteModalCancel.addEventListener('click', closeDeleteModal);
    if (deleteModalOverlay) {
        deleteModalOverlay.addEventListener('click', (e) => {
            if (e.target === deleteModalOverlay) closeDeleteModal();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (deleteModalOverlay && !deleteModalOverlay.hidden) {
                closeDeleteModal();
                return;
            }
            if (banModalOverlay && !banModalOverlay.hidden) {
                closeBanModal();
            }
        }
    });

    async function executePermanentDelete(targetUser) {
        const token = localStorage.getItem('token');
        if (!token || !targetUser) return false;

        deleteSubmitBusy = true;
        if (deleteModalConfirm) {
            deleteModalConfirm.disabled = true;
            deleteModalConfirm.textContent = 'Deleting...';
        }
        if (deleteModalCancel) deleteModalCancel.disabled = true;
        if (deleteModalClose) deleteModalClose.disabled = true;
        if (deleteModalError) {
            deleteModalError.hidden = true;
            deleteModalError.textContent = '';
        }

        try {
            const res = await fetch('/api/admin/users/' + encodeURIComponent(targetUser.id), {
                method: 'DELETE',
                headers: {
                    'Authorization': 'Bearer ' + token
                }
            });
            const data = await res.json().catch(() => ({}));

            if (res.ok) {
                deleteSubmitBusy = false;
                closeDeleteModal();
                allUsersData = allUsersData.filter(u => String(u.id) !== String(targetUser.id));
                applyFilters();
                showToast('Permanently deleted ' + (targetUser.username || 'user'), 'success');
                return true;
            } else {
                if (deleteModalError) {
                    deleteModalError.textContent = data.error || 'Failed to delete user account.';
                    deleteModalError.hidden = false;
                }
            }
        } catch (err) {
            if (deleteModalError) {
                deleteModalError.textContent = 'Server connection error.';
                deleteModalError.hidden = false;
            }
        } finally {
            deleteSubmitBusy = false;
            if (deleteModalConfirm) {
                deleteModalConfirm.disabled = false;
                deleteModalConfirm.textContent = 'Delete Permanently';
            }
            if (deleteModalCancel) deleteModalCancel.disabled = false;
            if (deleteModalClose) deleteModalClose.disabled = false;
        }
        return false;
    }

    if (deleteModalConfirm) {
        deleteModalConfirm.addEventListener('click', () => {
            if (!pendingDeleteTarget || deleteSubmitBusy) return;
            executePermanentDelete(pendingDeleteTarget);
        });
    }

    async function executeBan(targetUser, reason) {
        const token = localStorage.getItem('token');
        if (!token || !targetUser) return false;

        banSubmitBusy = true;
        if (banModalConfirm) {
            banModalConfirm.disabled = true;
            banModalConfirm.textContent = 'Banning...';
        }
        if (banModalError) {
            banModalError.hidden = true;
            banModalError.textContent = '';
        }

        try {
            const res = await fetch('/api/admin/users/' + targetUser.id, {
                method: 'PUT',
                headers: {
                    'Authorization': 'Bearer ' + token,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    status: 'banned',
                    ban_reason: (reason || '').trim()
                })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                banSubmitBusy = false;
                closeBanModal();
                const banInput = document.getElementById('ban-input');
                if (banInput && banInput.value.trim().toLowerCase() === (targetUser.username || '').toLowerCase()) {
                    banInput.value = '';
                }
                showToast('Banned ' + targetUser.username, 'danger');
                await loadUsers();
                return true;
            } else {
                if (banModalError) {
                    banModalError.textContent = data.error || 'Failed to ban user.';
                    banModalError.hidden = false;
                }
            }
        } catch (err) {
            if (banModalError) {
                banModalError.textContent = 'Server connection error.';
                banModalError.hidden = false;
            }
        } finally {
            banSubmitBusy = false;
            if (banModalConfirm) {
                banModalConfirm.disabled = false;
                banModalConfirm.textContent = 'Confirm Ban';
            }
        }
        return false;
    }

    if (banModalConfirm) {
        banModalConfirm.addEventListener('click', () => {
            if (!pendingBanTarget || banSubmitBusy) return;
            const reason = banReasonInput ? banReasonInput.value : '';
            executeBan(pendingBanTarget, reason);
        });
    }

    async function executeUnban(targetUser, triggerBtn) {
        const token = localStorage.getItem('token');
        if (!token || !targetUser) return;

        const originalLabel = triggerBtn ? triggerBtn.textContent : 'Unban';
        if (triggerBtn) {
            triggerBtn.disabled = true;
            triggerBtn.textContent = 'Unbanning...';
        }

        try {
            const res = await fetch('/api/admin/users/' + targetUser.id, {
                method: 'PUT',
                headers: {
                    'Authorization': 'Bearer ' + token,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ status: 'active' })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                const banInput = document.getElementById('ban-input');
                if (banInput && banInput.value.trim().toLowerCase() === (targetUser.username || '').toLowerCase()) {
                    banInput.value = '';
                }
                showToast('Unbanned ' + targetUser.username, 'success');
                await loadUsers();
            } else {
                showToast('Error: ' + (data.error || 'Failed to unban user'), 'danger');
            }
        } catch (err) {
            showToast('Server connection error', 'danger');
        } finally {
            if (triggerBtn && document.body.contains(triggerBtn)) {
                triggerBtn.disabled = false;
                triggerBtn.textContent = originalLabel;
            }
        }
    }

    async function executeApprove(targetUser, triggerBtn) {
        const token = localStorage.getItem('token');
        if (!token || !targetUser) return;
        if (triggerBtn) {
            triggerBtn.disabled = true;
            triggerBtn.textContent = 'Processing...';
        }
        try {
            const res = await fetch('/api/admin/users/' + targetUser.id, {
                method: 'PUT',
                headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'active', role: 'member' })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                showToast('Approved ' + targetUser.username, 'success');
                await loadUsers();
            } else {
                showToast('Error approving member: ' + (data.error || ''), 'danger');
                if (triggerBtn) {
                    triggerBtn.disabled = false;
                    triggerBtn.textContent = 'Approve';
                }
            }
        } catch (err) {
            showToast('Connection error during approval', 'danger');
            if (triggerBtn) {
                triggerBtn.disabled = false;
                triggerBtn.textContent = 'Approve';
            }
        }
    }

    // Event Delegation cho bảng User Management & Dropdowns
    document.addEventListener('click', async (e) => {
        // --- Approve / Ban / Unban trên từng dòng bảng ---
        const approveBtn = e.target.closest('.btn-approve');
        if (approveBtn) {
            const id = approveBtn.getAttribute('data-id');
            const targetUser = allUsersData.find(u => String(u.id) === String(id));
            if (targetUser) executeApprove(targetUser, approveBtn);
            return;
        }

        const rowBanBtn = e.target.closest('.btn-user-ban');
        if (rowBanBtn) {
            const id = rowBanBtn.getAttribute('data-id');
            const targetUser = allUsersData.find(u => String(u.id) === String(id));
            if (targetUser) openBanModal(targetUser);
            return;
        }

        const rowUnbanBtn = e.target.closest('.btn-user-unban');
        if (rowUnbanBtn) {
            const id = rowUnbanBtn.getAttribute('data-id');
            const targetUser = allUsersData.find(u => String(u.id) === String(id));
            if (targetUser) executeUnban(targetUser, rowUnbanBtn);
            return;
        }

        const rowDeleteBtn = e.target.closest('.btn-user-delete');
        if (rowDeleteBtn) {
            const id = rowDeleteBtn.getAttribute('data-id');
            const targetUser = allUsersData.find(u => String(u.id) === String(id));
            if (targetUser && canDeleteBannedUser(targetUser)) {
                openDeleteModal(targetUser);
            }
            return;
        }

        // --- Resolve Role Changing Dropdown ---
        if (!e.target.closest('.custom-select-wrapper')) {
            document.querySelectorAll('.custom-select-options').forEach(opt => opt.style.display = 'none');
        } else {
            const trigger = e.target.closest('.custom-select-trigger');
            if (trigger) {
                const options = trigger.nextElementSibling;
                const isVisible = options.style.display === 'block';
                document.querySelectorAll('.custom-select-options').forEach(opt => opt.style.display = 'none');
                if (!isVisible) options.style.display = 'block';
            }
        }

        const option = e.target.closest('.custom-option');
        if (option) {
            const wrapper = option.closest('.custom-select-wrapper');
            wrapper.querySelector('.custom-select-options').style.display = 'none';

            const id = option.getAttribute('data-id');
            const newRole = option.getAttribute('data-value');
            const token = localStorage.getItem('token');

            if (!confirm("Confirm: Change this member's role to " + newRole.toUpperCase() + "?")) {
                return;
            }

            try {
                const triggerText = wrapper.querySelector('.custom-select-trigger span');
                triggerText.textContent = "Processing...";
                wrapper.querySelector('.custom-select-trigger').style.opacity = '0.5';

                const res = await fetch("/api/admin/users/" + id, {
                    method: "PUT",
                    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
                    body: JSON.stringify({ role: newRole })
                });

                if (res.ok) {
                    showToast('Updated role to ' + newRole.toUpperCase(), 'success');
                    loadUsers();
                } else {
                    const errData = await res.json().catch(() => ({}));
                    showToast("Error changing role: " + (errData.error || ""), 'danger');
                    loadUsers();
                }
            } catch (err) {
                showToast("Connection error when changing role", 'danger');
                loadUsers();
            }
        }

        // --- Resolve Global Filter Dropdown ---
        if (!e.target.closest('.custom-global-filter')) {
            document.querySelectorAll('.cg-options').forEach(opt => opt.style.display = 'none');
        } else {
            const trigger = e.target.closest('.cg-trigger');
            if (trigger) {
                const options = trigger.nextElementSibling;
                const isVisible = options.style.display === 'block';
                document.querySelectorAll('.cg-options').forEach(opt => opt.style.display = 'none');
                if (!isVisible) options.style.display = 'block';
            }
        }

        const cgOpt = e.target.closest('.cg-opt');
        if (cgOpt) {
            const wrapper = cgOpt.closest('.custom-global-filter');
            wrapper.querySelector('.cg-options').style.display = 'none';

            const newValue = cgOpt.getAttribute('data-value');
            const textValue = cgOpt.textContent;
            const cgDisplay = document.getElementById('cg-display');
            if (cgDisplay) cgDisplay.textContent = textValue;

            currentGlobalFilter = newValue;
            applyFilters();
        }
    });

    // Tìm kiếm trực tiếp trên bảng User Management
    const usersSearchInput = document.getElementById('admin-users-search');
    if (usersSearchInput) {
        usersSearchInput.addEventListener('input', (e) => {
            currentSearchQuery = (e.target.value || '').trim();
            applyFilters();
        });
    }

    // --- Form Ban / Unban Account bên dưới bảng ---
    const btnBan = document.getElementById('btn-ban');
    const btnUnban = document.getElementById('btn-unban');
    const banInput = document.getElementById('ban-input');

    function resolveTargetFromBanInput() {
        if (!banInput || !banInput.value.trim()) {
            showToast('Please enter email or username!', 'danger');
            if (banInput) banInput.focus();
            return null;
        }
        const val = banInput.value.trim().toLowerCase();
        const targetUser = allUsersData.find(u =>
            (u.username && u.username.toLowerCase() === val) ||
            (u.email && u.email.toLowerCase() === val) ||
            (u.full_name && u.full_name.toLowerCase() === val)
        );
        if (!targetUser) {
            showToast('No member found with the entered information!', 'danger');
            return null;
        }
        if (currentUser && String(targetUser.id) === String(currentUser.id)) {
            showToast('You cannot Ban/Unban yourself!', 'danger');
            return null;
        }
        const myWeight = ROLE_WEIGHT[currentUser ? currentUser.role : ''] || 0;
        const targetWeight = ROLE_WEIGHT[targetUser.role || 'member'] || 1;
        if (myWeight <= targetWeight) {
            showToast('Permission denied: You can only Ban/Unban lower-ranked accounts.', 'danger');
            return null;
        }
        if (targetUser.username && targetUser.username.endsWith('@internal.edu.vn')) {
            showToast('Cannot modify internal accounts!', 'danger');
            return null;
        }
        return targetUser;
    }

    if (btnBan) {
        btnBan.addEventListener('click', () => {
            const targetUser = resolveTargetFromBanInput();
            if (!targetUser) return;
            openBanModal(targetUser);
        });
    }

    if (btnUnban) {
        btnUnban.addEventListener('click', () => {
            const targetUser = resolveTargetFromBanInput();
            if (!targetUser) return;
            if (targetUser.status !== 'banned') {
                showToast(targetUser.username + ' is not currently banned.', '');
                return;
            }
            executeUnban(targetUser, btnUnban);
        });
    }

    // === ADD MEMBERS MODAL (ADMIN / OWNER ONLY) ===
    const btnOpenAddMembers = document.getElementById('btn-open-add-members');
    const addModalOverlay = document.getElementById('admin-add-members-modal-overlay');
    const addModalClose = document.getElementById('admin-add-members-close');
    const addModalCancel = document.getElementById('admin-add-members-cancel');
    const addModalSubmit = document.getElementById('admin-add-members-submit');
    const addTabBtns = document.querySelectorAll('.admin-add-tab');
    const addPanelSingle = document.getElementById('add-panel-single');
    const addPanelBulk = document.getElementById('add-panel-bulk');
    const addSingleEmail = document.getElementById('add-single-email');
    const addSingleName = document.getElementById('add-single-name');
    const addSingleRole = document.getElementById('add-single-role');
    const addBulkTextarea = document.getElementById('add-bulk-textarea');
    const addBulkRole = document.getElementById('add-bulk-role');
    const addSendInvite = document.getElementById('add-members-send-invite');
    const addModalError = document.getElementById('admin-add-members-error');
    const addModalResult = document.getElementById('admin-add-members-result');

    let addMode = 'single';
    let addSubmitBusy = false;

    const canAddMembers = currentUser && (currentUser.role === 'admin' || currentUser.role === 'owner');
    if (btnOpenAddMembers && canAddMembers) {
        btnOpenAddMembers.hidden = false;
    }

    function populateAddRoleSelects() {
        const myWeight = ROLE_WEIGHT[currentUser ? currentUser.role : ''] || 0;
        const assignable = ['member', 'developer', 'staff', 'admin'].filter(r => ROLE_WEIGHT[r] < myWeight);
        [addSingleRole, addBulkRole].forEach(sel => {
            if (!sel) return;
            sel.innerHTML = '';
            assignable.forEach(r => {
                const opt = document.createElement('option');
                opt.value = r;
                opt.textContent = r.charAt(0).toUpperCase() + r.slice(1);
                if (r === 'member') opt.selected = true;
                sel.appendChild(opt);
            });
        });
    }

    function switchAddMode(mode) {
        addMode = mode === 'bulk' ? 'bulk' : 'single';
        addTabBtns.forEach(btn => {
            const active = btn.getAttribute('data-add-mode') === addMode;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (addPanelSingle) addPanelSingle.hidden = addMode !== 'single';
        if (addPanelBulk) addPanelBulk.hidden = addMode !== 'bulk';
        if (addModalError) {
            addModalError.hidden = true;
            addModalError.textContent = '';
        }
    }

    function openAddMembersModal() {
        if (!canAddMembers || !addModalOverlay) return;
        populateAddRoleSelects();
        switchAddMode('single');
        if (addSingleEmail) addSingleEmail.value = '';
        if (addSingleName) addSingleName.value = '';
        if (addBulkTextarea) addBulkTextarea.value = '';
        if (addSendInvite) addSendInvite.checked = true;
        if (addModalError) {
            addModalError.hidden = true;
            addModalError.textContent = '';
        }
        if (addModalResult) {
            addModalResult.hidden = true;
            addModalResult.innerHTML = '';
        }
        if (addModalSubmit) {
            addModalSubmit.disabled = false;
            addModalSubmit.textContent = 'Create Accounts';
        }
        addModalOverlay.hidden = false;
        setTimeout(() => {
            if (addSingleEmail) addSingleEmail.focus();
        }, 30);
    }

    function closeAddMembersModal() {
        if (addSubmitBusy) return;
        if (addModalOverlay) addModalOverlay.hidden = true;
    }

    function parseBulkLines(rawText, defaultRole) {
        const lines = String(rawText || '').split(/\r?\n/);
        const members = [];
        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            // Support "email, Full Name" or "email; Full Name" or "email\tFull Name" or plain "email"
            const parts = line.split(/[,;\t]/);
            const email = (parts[0] || '').trim();
            const displayName = parts.slice(1).join(' ').trim();
            members.push({ email, displayName, role: defaultRole || 'member' });
        }
        return members;
    }

    function renderImportSummary(data) {
        if (!addModalResult) return;
        const created = Array.isArray(data.created) ? data.created : [];
        const skipped = Array.isArray(data.skippedExisting) ? data.skippedExisting : [];
        const invalid = Array.isArray(data.invalid) ? data.invalid : [];
        const inviteSent = Number(data.inviteEmailsSent) || 0;
        const inviteErrs = Array.isArray(data.inviteEmailErrors) ? data.inviteEmailErrors : [];

        let html = '<div class="admin-add-result-stats">';
        html += `<span class="admin-add-stat admin-add-stat--created">Created: ${created.length}</span>`;
        html += `<span class="admin-add-stat admin-add-stat--skipped">Skipped (Existing): ${skipped.length}</span>`;
        html += `<span class="admin-add-stat admin-add-stat--invalid">Invalid: ${invalid.length}</span>`;
        html += '</div>';

        if (inviteSent > 0 || inviteErrs.length > 0) {
            html += `<div style="margin-bottom:6px;font-weight:600;">Welcome emails sent: ${inviteSent}${inviteErrs.length ? ` (${inviteErrs.length} failed)` : ''}</div>`;
        }

        if (skipped.length > 0) {
            html += '<div><strong>Skipped existing:</strong><ul class="admin-add-result-list">' +
                skipped.map(s => `<li>${escapeHtml(s.email)} — ${escapeHtml(s.reason || 'Already exists')}</li>`).join('') +
                '</ul></div>';
        }
        if (invalid.length > 0) {
            html += '<div style="margin-top:6px;"><strong>Invalid entries:</strong><ul class="admin-add-result-list">' +
                invalid.map(x => `<li>${escapeHtml(x.email || '(empty)')} — ${escapeHtml(x.reason || 'Invalid')}</li>`).join('') +
                '</ul></div>';
        }

        addModalResult.innerHTML = html;
        addModalResult.hidden = false;
    }

    addTabBtns.forEach(btn => {
        btn.addEventListener('click', () => switchAddMode(btn.getAttribute('data-add-mode')));
    });
    if (btnOpenAddMembers) btnOpenAddMembers.addEventListener('click', openAddMembersModal);
    if (addModalClose) addModalClose.addEventListener('click', closeAddMembersModal);
    if (addModalCancel) addModalCancel.addEventListener('click', closeAddMembersModal);
    if (addModalOverlay) {
        addModalOverlay.addEventListener('click', (e) => {
            if (e.target === addModalOverlay) closeAddMembersModal();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && addModalOverlay && !addModalOverlay.hidden) {
            closeAddMembersModal();
        }
    });

    if (addModalSubmit) {
        addModalSubmit.addEventListener('click', async () => {
            if (addSubmitBusy) return;
            if (addModalError) {
                addModalError.hidden = true;
                addModalError.textContent = '';
            }
            if (addModalResult) {
                addModalResult.hidden = true;
                addModalResult.innerHTML = '';
            }

            let members = [];
            if (addMode === 'single') {
                const email = addSingleEmail ? addSingleEmail.value.trim() : '';
                const displayName = addSingleName ? addSingleName.value.trim() : '';
                const role = addSingleRole ? addSingleRole.value : 'member';
                if (!email) {
                    if (addModalError) {
                        addModalError.textContent = 'Please enter an email address.';
                        addModalError.hidden = false;
                    }
                    if (addSingleEmail) addSingleEmail.focus();
                    return;
                }
                members = [{ email, displayName, role }];
            } else {
                const defaultRole = addBulkRole ? addBulkRole.value : 'member';
                members = parseBulkLines(addBulkTextarea ? addBulkTextarea.value : '', defaultRole);
                if (members.length === 0) {
                    if (addModalError) {
                        addModalError.textContent = 'Please paste at least one email address.';
                        addModalError.hidden = false;
                    }
                    if (addBulkTextarea) addBulkTextarea.focus();
                    return;
                }
            }

            const token = localStorage.getItem('token');
            if (!token) {
                showToast('Session expired. Please log in again.', 'danger');
                return;
            }

            addSubmitBusy = true;
            addModalSubmit.disabled = true;
            addModalSubmit.textContent = 'Creating...';

            try {
                const res = await fetch('/api/admin/users/import', {
                    method: 'POST',
                    headers: {
                        'Authorization': 'Bearer ' + token,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        members,
                        sendInviteEmail: addSendInvite ? addSendInvite.checked : false
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    if (addModalError) {
                        addModalError.textContent = data.error || 'Failed to create accounts.';
                        addModalError.hidden = false;
                    }
                    return;
                }

                renderImportSummary(data);
                const createdCount = Array.isArray(data.created) ? data.created.length : 0;
                if (createdCount > 0) {
                    showToast(`Created ${createdCount} member account${createdCount === 1 ? '' : 's'}!`, 'success');
                    if (addMode === 'single') {
                        if (addSingleEmail) addSingleEmail.value = '';
                        if (addSingleName) addSingleName.value = '';
                    } else if (addBulkTextarea) {
                        addBulkTextarea.value = '';
                    }
                    await loadUsers();
                } else {
                    showToast('No new accounts were created. Check the summary below.', '');
                }
            } catch (err) {
                if (addModalError) {
                    addModalError.textContent = 'Server connection error.';
                    addModalError.hidden = false;
                }
            } finally {
                addSubmitBusy = false;
                addModalSubmit.disabled = false;
                addModalSubmit.textContent = 'Create Accounts';
            }
        });
    }

    loadUsers();
});
