// NoteSpark Application Logic
const chatEl = document.getElementById('chat');
const fileInput = document.getElementById('fileInput');
const fileList = document.getElementById('fileList');
const activeDocTitle = document.getElementById('activeDocTitle');
const statusBox = document.getElementById('statusBox');
const statusDot = document.getElementById('statusDot');
const questionInput = document.getElementById('question');
const sendBtn = document.getElementById('sendBtn');
const typingIndicator = document.getElementById('typingIndicator');
const dropZone = document.getElementById('dropZone');
const newChatBtn = document.getElementById('newChatBtn');

let indexReady = false;
let currentBotMessageHandles = null;

// ── Client-Side History Manager (ChatGPT / Claude UX) ─────────────────────────
const ChatHistory = {
    KEY_SESSIONS: 'chatnotes_sessions_v2',
    KEY_ACTIVE: 'chatnotes_active_id_v2',

    getSessions() {
        try {
            return JSON.parse(localStorage.getItem(this.KEY_SESSIONS)) || [];
        } catch (e) {
            return [];
        }
    },

    saveSessions(sessions) {
        try {
            localStorage.setItem(this.KEY_SESSIONS, JSON.stringify(sessions));
        } catch (e) {
            console.warn("Failed to save sessions to localStorage:", e);
        }
    },

    getActiveId() {
        return localStorage.getItem(this.KEY_ACTIVE);
    },

    setActiveId(id) {
        if (id) {
            localStorage.setItem(this.KEY_ACTIVE, id);
        } else {
            localStorage.removeItem(this.KEY_ACTIVE);
        }
    },

    createSession(title = 'New Conversation') {
        const sessions = this.getSessions();
        const id = 'sess_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
        const newSession = {
            id: id,
            title: title,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: []
        };
        sessions.unshift(newSession);
        this.saveSessions(sessions);
        this.setActiveId(id);
        this.renderHistoryList();
        return newSession;
    },

    getActiveSession() {
        const activeId = this.getActiveId();
        const sessions = this.getSessions();
        if (!activeId) {
            if (sessions.length > 0) {
                this.setActiveId(sessions[0].id);
                return sessions[0];
            }
            return null;
        }
        return sessions.find(s => s.id === activeId) || null;
    },

    addMessage(role, text, sources = null) {
        let session = this.getActiveSession();
        if (!session) {
            const title = text ? (text.length > 28 ? text.substring(0, 28) + '...' : text) : 'New Conversation';
            session = this.createSession(title);
        }

        const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        session.messages.push({
            role: role,
            text: text,
            timestamp: timestamp,
            sources: sources
        });
        session.updatedAt = Date.now();

        // Update session title on first user question
        if (role === 'user' && (session.title === 'New Conversation' || session.messages.filter(m => m.role === 'user').length === 1)) {
            session.title = text.length > 28 ? text.substring(0, 28) + '...' : text;
        }

        const sessions = this.getSessions();
        const idx = sessions.findIndex(s => s.id === session.id);
        if (idx !== -1) {
            sessions[idx] = session;
            this.saveSessions(sessions);
        }
        this.renderHistoryList();
    },

    updateLastBotMessage(text, sources = null) {
        const session = this.getActiveSession();
        if (!session || session.messages.length === 0) return;
        const lastMsg = session.messages[session.messages.length - 1];
        if (lastMsg && lastMsg.role === 'bot') {
            lastMsg.text = text;
            if (sources) lastMsg.sources = sources;
        } else {
            const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            session.messages.push({
                role: 'bot',
                text: text,
                timestamp: timestamp,
                sources: sources
            });
        }
        session.updatedAt = Date.now();
        const sessions = this.getSessions();
        const idx = sessions.findIndex(s => s.id === session.id);
        if (idx !== -1) {
            sessions[idx] = session;
            this.saveSessions(sessions);
        }
    },

    switchSession(id) {
        this.setActiveId(id);
        this.renderHistoryList();
        this.loadActiveSessionUI();
    },

    deleteSession(id, e) {
        if (e) e.stopPropagation();
        let sessions = this.getSessions();
        sessions = sessions.filter(s => s.id !== id);
        this.saveSessions(sessions);

        if (this.getActiveId() === id) {
            if (sessions.length > 0) {
                this.setActiveId(sessions[0].id);
                this.loadActiveSessionUI();
            } else {
                this.setActiveId(null);
                renderEmptyState();
            }
        }
        this.renderHistoryList();
    },

    clearAllSessions() {
        this.saveSessions([]);
        this.setActiveId(null);
        this.renderHistoryList();
        renderEmptyState();
    },

    renderHistoryList() {
        const listEl = document.getElementById('historyList');
        const countEl = document.getElementById('historyCount');
        if (!listEl) return;

        const sessions = this.getSessions();
        if (countEl) countEl.textContent = sessions.length;

        if (sessions.length === 0) {
            listEl.innerHTML = '<div class="history-empty-msg">No previous chats</div>';
            return;
        }

        const activeId = this.getActiveId();
        listEl.innerHTML = '';

        sessions.forEach(sess => {
            const card = document.createElement('div');
            card.className = `history-card ${sess.id === activeId ? 'active' : ''}`;
            card.innerHTML = `
                <div class="history-card-content">
                    <i data-lucide="message-square"></i>
                    <span class="history-title" title="${escapeHtml(sess.title)}">${escapeHtml(sess.title)}</span>
                </div>
                <button class="history-delete-btn" title="Delete conversation">
                    <i data-lucide="trash" style="width: 12px; height: 12px;"></i>
                </button>
            `;
            card.addEventListener('click', () => this.switchSession(sess.id));
            card.querySelector('.history-delete-btn').addEventListener('click', (e) => this.deleteSession(sess.id, e));
            listEl.appendChild(card);
        });

        if (window.lucide) lucide.createIcons();
    },

    loadActiveSessionUI() {
        const session = this.getActiveSession();
        chatEl.innerHTML = '';

        if (!session || !session.messages || session.messages.length === 0) {
            renderEmptyState();
            return;
        }

        session.messages.forEach(msg => {
            const handles = addMessage(msg.role, msg.text, msg.timestamp);
            if (msg.role === 'bot' && msg.sources && msg.sources.length > 0 && handles) {
                renderSources(msg.sources, handles);
            }
        });

        chatEl.scrollTop = chatEl.scrollHeight;
    }
};

// Initial Setup
document.addEventListener('DOMContentLoaded', () => {
    lucide.createIcons();
    ChatHistory.renderHistoryList();
    if (ChatHistory.getActiveSession()) {
        ChatHistory.loadActiveSessionUI();
    }
    refreshStatus();
});

// New Chat Button Handler
if (newChatBtn) {
    newChatBtn.addEventListener('click', () => {
        ChatHistory.createSession('New Conversation');
        renderEmptyState();
        questionInput.focus();
    });
}

// Render Empty Chat State
function renderEmptyState() {
    chatEl.innerHTML = `
        <div id="emptyState" class="empty-state">
            <div class="empty-icon-glow">
                <i data-lucide="message-square-plus"></i>
            </div>
            <h3>Ask your notes anything</h3>
            <p>Upload a textbook, article, notes, or any PDF/TXT/MD, and this assistant will read it to answer your questions with citations.</p>
            
            <div class="suggested-queries">
                <button class="suggestion-chip" onclick="useQuerySuggestion(this)">Summarize this document in 5 key takeaways.</button>
                <button class="suggestion-chip" onclick="useQuerySuggestion(this)">What are the core concepts or definitions introduced?</button>
                <button class="suggestion-chip" onclick="useQuerySuggestion(this)">Are there any action items or next steps mentioned?</button>
            </div>
        </div>
    `;
    if (window.lucide) lucide.createIcons();
}

// Helper to get or generate persistent isolated user ID per browser device
function getUserId() {
    let uid = localStorage.getItem('chatnotes_user_id');
    if (!uid) {
        uid = 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
        localStorage.setItem('chatnotes_user_id', uid);
    }
    return uid;
}

// Refresh System Status from API
async function refreshStatus() {
    try {
        const d = await fetch('/api/status', {
            headers: { 'X-User-Id': getUserId() }
        }).then(r => r.json());
        indexReady = !!d.index_ready;

        // Update system status indicator
        if (statusDot && statusBox) {
            statusDot.className = 'status-dot-pulse';
            statusBox.className = 'status-pill';

            if (!d.groq_key_set) {
                statusDot.className = 'status-dot-pulse error';
                statusBox.className = 'status-pill status-error-pill';
                statusBox.textContent = 'API key missing';
                updateComposerState(false, false);
            } else if (!d.index_ready) {
                statusDot.className = 'status-dot-pulse warning';
                statusBox.className = 'status-pill status-loading';
                statusBox.textContent = 'Awaiting document';
                updateComposerState(false, true);
            } else {
                statusDot.className = 'status-dot-pulse success';
                statusBox.className = 'status-pill status-ready';
                statusBox.textContent = 'System Ready';
                updateComposerState(true, true);
            }
        }

        // Render current files list dynamically
        if (fileList) {
            fileList.innerHTML = '';
            const currentFiles = d.current_files || [];
            
            if (currentFiles.length > 0) {
                currentFiles.forEach(filename => {
                    const iconName = getFileIconName(filename);
                    const fileCard = document.createElement('div');
                    fileCard.className = 'current-file-card';
                    fileCard.innerHTML = `
                        <div class="file-icon-wrapper">
                            <i data-lucide="${iconName}"></i>
                        </div>
                        <div class="file-details">
                            <p class="file-name truncate" title="${escapeHtml(filename)}">${escapeHtml(filename)}</p>
                            <p class="file-status-sub">Ready to query</p>
                        </div>
                        <button class="file-delete-btn" title="Delete document">
                            <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                        </button>
                    `;
                    fileCard.querySelector('.file-delete-btn').addEventListener('click', () => {
                        removeDocument(filename);
                    });
                    fileList.appendChild(fileCard);
                });
                
                // Update active header document title info
                if (activeDocTitle) {
                    const docCount = currentFiles.length;
                    activeDocTitle.textContent = `${docCount} Document${docCount > 1 ? 's' : ''} Loaded`;
                }
                const headerSub = document.querySelector('.workspace-header p');
                if (headerSub) {
                    headerSub.textContent = currentFiles.join(', ');
                }
            } else {
                fileList.innerHTML = `
                    <div class="file-list-empty">
                        No documents loaded
                    </div>
                `;
                if (activeDocTitle) {
                    activeDocTitle.textContent = 'No Active Document';
                }
                const headerSub = document.querySelector('.workspace-header p');
                if (headerSub) {
                    headerSub.textContent = 'Upload files on the left to start querying';
                }
            }
        }
        
        if (window.lucide) {
            lucide.createIcons();
        }
    } catch (err) {
        console.error("Failed to fetch system status:", err);
        if (statusDot && statusBox) {
            statusDot.className = 'status-dot-pulse error';
            statusBox.className = 'status-pill status-error-pill';
            statusBox.textContent = 'Connection failed';
        }
    }
}

// Enable/Disable composer input and button
function updateComposerState(isReady, hasKey) {
    if (!hasKey) {
        questionInput.disabled = true;
        questionInput.placeholder = "Configure GROQ_API_KEY or MISTRAL_API_KEY in .env to start...";
        sendBtn.disabled = true;
        sendBtn.title = "LLM API credentials are not set";
    } else if (!isReady) {
        questionInput.disabled = false;
        questionInput.placeholder = "Upload a document on the left to enable AI answers...";
        sendBtn.disabled = false;
        sendBtn.title = "Send question";
    } else {
        questionInput.disabled = false;
        questionInput.placeholder = "Ask a question about the loaded notes...";
        sendBtn.disabled = false;
        sendBtn.title = "Send question";
    }
}

// Utility to change icon depending on the file suffix
function getFileIconName(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'file-text';
    if (ext === 'md') return 'file-code';
    return 'file-signature';
}

// Remove single document trigger
async function removeDocument(filename) {
    if (!confirm(`Are you sure you want to remove "${filename}" from the context index?`)) return;
    
    try {
        const res = await fetch('/api/remove_file', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-User-Id': getUserId()
            },
            body: JSON.stringify({ filename })
        });
        
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.detail || "Failed to delete file.");
        }
        
        await refreshStatus();
        showToast(`Document "${filename}" removed from context index.`, 'success');
    } catch (err) {
        showToast("Deletion failed: " + err.message, 'error');
    }
}

// Drag & Drop File Upload Actions
['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add('drag-over');
    }, false);
});

['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-over');
    }, false);
});

dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = Array.from(dt.files);
    if (files.length > 0) {
        handleMultipleFilesUpload(files);
    }
});

fileInput.addEventListener('change', (e) => {
    const files = Array.from(e.target.files);
    if (files.length > 0) {
        handleMultipleFilesUpload(files);
    }
});

// Multiple Files Upload Handler
async function handleMultipleFilesUpload(files) {
    const validExtensions = ['pdf', 'txt', 'md'];
    const invalidFiles = files.filter(f => !validExtensions.includes(f.name.split('.').pop().toLowerCase()));
    
    if (invalidFiles.length > 0) {
        showToast("Unsupported format found! Upload only PDF, TXT, or MD.", "error");
        return;
    }

    const tempCards = [];
    // Remove the empty list container placeholder if present
    const emptyMsg = fileList.querySelector('.file-list-empty');
    if (emptyMsg) emptyMsg.remove();

    // Render loading cards for each file
    files.forEach(file => {
        const tempCard = document.createElement('div');
        tempCard.className = 'current-file-card temp-uploading';
        tempCard.style.borderColor = 'rgba(245, 158, 11, 0.3)';
        tempCard.style.background = 'rgba(245, 158, 11, 0.03)';
        tempCard.innerHTML = `
            <div class="file-icon-wrapper">
                <div class="typing-dots" style="padding:0;"><span></span><span></span><span></span></div>
            </div>
            <div class="file-details">
                <p class="file-name truncate">${escapeHtml(file.name)}</p>
                <p class="file-status-sub">Uploading & indexing...</p>
            </div>
        `;
        fileList.appendChild(tempCard);
        tempCards.push(tempCard);
    });
    
    const fd = new FormData();
    files.forEach(file => {
        fd.append('files', file); // 'files' is the parameter name in backend FastAPI upload route
    });
    
    try {
        const res = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'X-User-Id': getUserId() },
            body: fd
        });
        
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.detail || "Server failed to process documents.");
        }
        
        await refreshStatus();
        showToast(`${files.length} document(s) uploaded and indexed successfully!`, "success");
    } catch (err) {
        showToast("Upload & Indexing failed: " + err.message, "error");
        // Remove the temporary loading cards on failure
        tempCards.forEach(card => card.remove());
        await refreshStatus();
    } finally {
        fileInput.value = '';
    }
}

// Clear Chat Action
document.getElementById('clearBtn').addEventListener('click', async () => {
    if (!confirm("Are you sure you want to clear all conversations and reset the workspace?")) return;
    
    try {
        // 1. Clear files and index database on backend for this user
        const res = await fetch('/api/clear', {
            method: 'POST',
            headers: { 'X-User-Id': getUserId() }
        });
        if (!res.ok) {
            throw new Error("Failed to clear backend database index.");
        }
        
        // 2. Wipe client-side sessions
        ChatHistory.clearAllSessions();
        
        // 3. Wipes documents view in the sidebar status list
        await refreshStatus();
        showToast("Workspace and conversation history reset successfully.", "success");
    } catch (err) {
        showToast("Clear failed: " + err.message, "error");
    }
});

// Markdown Rendering Engine (ChatGPT & Claude grade formatting)
function escapeHtml(s) {
    return s.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
}

function renderMarkdown(text) {
    if (!text) return "";
    
    // If marked.js is loaded, use it with GitHub Flavored Markdown and line breaks
    if (typeof marked !== 'undefined' && marked.parse) {
        try {
            marked.setOptions({
                breaks: true,
                gfm: true
            });
            return marked.parse(text);
        } catch (e) {
            console.warn("marked.parse error, falling back to built-in renderer:", e);
        }
    }
    
    // Built-in Enhanced Fallback Markdown Engine
    let html = escapeHtml(text);
    
    // 1. Code blocks
    const codeBlocks = [];
    html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
        codeBlocks.push(`<pre><code class="language-${lang}">${code.trim()}</code></pre>`);
        return `\x00BLOCK${codeBlocks.length - 1}\x00`;
    });
    
    // 2. Inline code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    
    // 3. Bold & Italic (***text*** or **text** or *text*)
    html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/___([^_]+)___/g, '<strong><em>$1</em></strong>');
    html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    html = html.replace(/_([^_]+)_/g, '<em>$1</em>');
    
    // 4. Headings
    html = html.replace(/^### (.*$)/gim, '<h3 class="text-base font-semibold mt-3 mb-1 text-white">$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2 class="text-lg font-bold mt-4 mb-2 text-white">$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1 class="text-xl font-extrabold mt-4 mb-2 text-white">$1</h1>');
    
    // 5. Blockquotes and Horizontal Rules
    html = html.replace(/^\> (.*$)/gim, '<blockquote class="border-l-4 border-orange-500 pl-3 my-2 text-gray-300 italic">$1</blockquote>');
    html = html.replace(/^---$/gim, '<hr class="border-gray-700 my-4" />');
    
    // 6. Process Lists and Paragraphs Line-by-Line
    const lines = html.split('\n');
    const outputLines = [];
    let inUl = false;
    let inOl = false;
    
    for (const line of lines) {
        const cleanLine = line.trim();
        const ulMatch = line.match(/^(\s*)[-*•]\s+(.*)/);
        const olMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)/);
        
        if (ulMatch) {
            if (inOl) { outputLines.push('</ol>'); inOl = false; }
            if (!inUl) { outputLines.push('<ul class="list-disc ml-5 my-1 space-y-1">'); inUl = true; }
            outputLines.push(`<li>${ulMatch[2]}</li>`);
        } else if (olMatch) {
            if (inUl) { outputLines.push('</ul>'); inUl = false; }
            if (!inOl) { outputLines.push('<ol class="list-decimal ml-5 my-1 space-y-1">'); inOl = true; }
            outputLines.push(`<li>${olMatch[3]}</li>`);
        } else {
            if (inUl) { outputLines.push('</ul>'); inUl = false; }
            if (inOl) { outputLines.push('</ol>'); inOl = false; }
            if (cleanLine.startsWith('\x00BLOCK') || cleanLine.startsWith('<h') || cleanLine.startsWith('<blockquote') || cleanLine.startsWith('<hr')) {
                outputLines.push(line);
            } else if (cleanLine !== '') {
                outputLines.push(`<p class="mb-2">${line}</p>`);
            }
        }
    }
    
    if (inUl) outputLines.push('</ul>');
    if (inOl) outputLines.push('</ol>');
    
    let finalHtml = outputLines.join('\n');
    
    // Restore Code Blocks
    finalHtml = finalHtml.replace(/\x00BLOCK(\d+)\x00/g, (_, index) => {
        return codeBlocks[index];
    });
    
    return finalHtml;
}

// Add message to chat list UI
function addMessage(role, text, customTimestamp = null) {
    const emptyState = document.getElementById('emptyState');
    if (emptyState) emptyState.remove();

    const row = document.createElement('div');
    row.className = `message-row ${role}`;

    const timestamp = customTimestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (role === 'user') {
        row.innerHTML = `
            <div class="message-content-wrapper">
                <div class="message-meta">You · ${timestamp}</div>
                <div class="message-bubble">${escapeHtml(text)}</div>
            </div>
            <div class="message-avatar">
                <i data-lucide="user"></i>
            </div>
        `;
    } else {
        row.innerHTML = `
            <div class="message-avatar">
                <i data-lucide="sparkles"></i>
            </div>
            <div class="message-content-wrapper">
                <div class="message-meta">Assistant · ${timestamp}</div>
                <div class="message-bubble content"></div>
                <div class="sources-citation-wrapper hidden"></div>
            </div>
        `;
    }

    chatEl.appendChild(row);
    if (window.lucide) lucide.createIcons();
    chatEl.scrollTop = chatEl.scrollHeight;

    if (role === 'bot') {
        const contentDiv = row.querySelector('.content');
        if (text) contentDiv.innerHTML = renderMarkdown(text);
        return {
            contentDiv: contentDiv,
            sourcesWrapper: row.querySelector('.sources-citation-wrapper')
        };
    }
    return null;
}

// Suggestion Queries Click Helper
function useQuerySuggestion(button) {
    questionInput.value = button.textContent;
    questionInput.focus();
}

// Question Sender
async function sendQuestion() {
    const question = questionInput.value.trim();
    if (!question) return;
    
    // Clear Input
    questionInput.value = '';
    
    // 1. Add User Message to UI and Save to Local History
    addMessage('user', question);
    ChatHistory.addMessage('user', question);
    
    // 2. Create bot placeholder message
    currentBotMessageHandles = addMessage('bot', '');
    
    // Show typing status
    typingIndicator.classList.remove('hidden');
    chatEl.scrollTop = chatEl.scrollHeight;
    
    let fullText = '';
    let sourcesData = null;
    
    try {
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'X-User-Id': getUserId()
            },
            body: JSON.stringify({ question })
        });
        
        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.detail || "API failed to respond.");
        }
        
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            buf += decoder.decode(value, { stream: true });
            
            const events = buf.split('\n\n');
            buf = events.pop();
            
            for (const evt of events) {
                if (!evt.trim()) continue;
                
                let eventType = 'message';
                let data = '';
                
                for (const line of evt.split('\n')) {
                    if (line.startsWith('event: ')) {
                        eventType = line.slice(7);
                    } else if (line.startsWith('data: ')) {
                        data = line.slice(6);
                    }
                }
                
                if (eventType === 'sources') {
                    sourcesData = JSON.parse(data);
                    renderSources(sourcesData, currentBotMessageHandles);
                } else if (eventType === 'error') {
                    throw new Error(JSON.parse(data));
                } else if (eventType !== 'done' && data) {
                    fullText += JSON.parse(data);
                    currentBotMessageHandles.contentDiv.innerHTML = renderMarkdown(fullText) + '<span class="typing-cursor"></span>';
                    chatEl.scrollTop = chatEl.scrollHeight;
                }
            }
        }
        
        // Save complete bot response to Local History
        ChatHistory.updateLastBotMessage(fullText, sourcesData);
        
    } catch (err) {
        console.error("Chat failure:", err);
        const errMsg = `<span style="color:var(--error); font-weight:600;"><i data-lucide="alert-circle" style="width:14px;height:14px;vertical-align:text-bottom;margin-right:4px;"></i>${err.message}</span>`;
        if (currentBotMessageHandles && currentBotMessageHandles.contentDiv) {
            currentBotMessageHandles.contentDiv.innerHTML = errMsg;
        }
        ChatHistory.updateLastBotMessage(errMsg, null);
        if (window.lucide) lucide.createIcons();
    } finally {
        typingIndicator.classList.add('hidden');
        if (currentBotMessageHandles && currentBotMessageHandles.contentDiv) {
            const cursor = currentBotMessageHandles.contentDiv.querySelector('.typing-cursor');
            if (cursor) cursor.remove();
        }
        currentBotMessageHandles = null;
        chatEl.scrollTop = chatEl.scrollHeight;
    }
}

// Render citation sources
function renderSources(sources, handles = null) {
    const targetHandles = handles || currentBotMessageHandles;
    if (!sources || sources.length === 0 || !targetHandles) return;
    
    const wrapper = targetHandles.sourcesWrapper;
    if (!wrapper) return;
    wrapper.classList.remove('hidden');
    
    let itemsHtml = '';
    sources.forEach((s, idx) => {
        itemsHtml += `
            <div class="source-item">
                <b>Source Chunk ${idx + 1} • ${escapeHtml(s.source)}</b>
                <div>${escapeHtml(s.preview)}</div>
            </div>
        `;
    });
    
    wrapper.innerHTML = `
        <details class="sources-citation-details">
            <summary class="sources-summary">
                <i data-lucide="search" style="width:12px;height:12px;"></i>
                <span>Context verified from ${sources.length} document chunks</span>
            </summary>
            <div class="sources-content-box">
                ${itemsHtml}
            </div>
        </details>
    `;
    
    if (window.lucide) lucide.createIcons();
    chatEl.scrollTop = chatEl.scrollHeight;
}

// Toast notification display helper
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconName = 'info';
    if (type === 'success') iconName = 'check-circle';
    if (type === 'error') iconName = 'alert-triangle';
    
    toast.innerHTML = `
        <i data-lucide="${iconName}"></i>
        <span>${escapeHtml(message)}</span>
    `;
    
    container.appendChild(toast);
    if (window.lucide) lucide.createIcons();
    
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// Event Listeners for Composer Interaction
sendBtn.addEventListener('click', sendQuestion);
questionInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        sendQuestion();
    }
});
