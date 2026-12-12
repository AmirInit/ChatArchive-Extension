(function registerPlatformAdapters(globalScope) {
  const app = globalScope.ChatArchive;

  // Narrow role-specific boundaries can be nested in a generic exchange, or
  // in one another. Keep the two speakers in a single document-order pass.
  const explicit = {
    user: [
      "[data-role='user']",
      "[data-message-author-role='user']",
      "[data-testid='user-message']"
    ],
    assistant: [
      "[data-role='assistant']",
      "[data-message-author-role='assistant']",
      "[data-testid='assistant-message']"
    ]
  };
  const boundaries = {
    chatgpt: {
      user: [
        "[data-turn='user']",
        "[data-user-message-bubble]:not([data-user-message-bubble='false'])",
        "[data-content-search-unit-key$=':user']",
        "[data-chatgpt-search-unit-key$=':user']"
      ],
      assistant: [
        "[data-turn='assistant']",
        "[data-content-search-unit-key$=':assistant']",
        "[data-chatgpt-search-unit-key$=':assistant']",
        "[data-markdown-text-style='assistant-message']:not([data-markdown-text-tone='tertiary'])"
      ]
    },
    claude: {
      user: [".font-user-message", "[class~='!font-user-message']"],
      assistant: [
        ".font-claude-response",
        ".font-claude-response-body",
        ".font-claude-message",
        "[data-is-streaming]"
      ]
    },
    gemini: {
      user: [
        "user-query",
        "user-query-content",
        ".user-query",
        ".query-content",
        ".user-message",
        "chat-window-content .query-text",
        "#chat-history .query-text"
      ],
      assistant: [
        "model-response",
        ".model-response",
        ".model-message",
        "[data-message-author-role='model']",
        "chat-window-content response-container",
        "#chat-history response-container",
        "chat-window-content message-content",
        "#chat-history message-content"
      ]
    },
    perplexity: {
      user: [
        "[data-author='user']",
        "main [class~='group/query']",
        "main [data-testid='query']",
        "[role='main'] [class~='group/query']",
        "main [data-testid='thread-query']"
      ],
      assistant: [
        "[data-author='assistant']",
        "main [data-testid='answer']",
        "main .prose",
        "main .markdown",
        "[role='main'] .markdown",
        "[role='main'] .prose",
        "main [data-testid='thread-answer']"
      ]
    }
  };

  function collectAttributeHints(node) {
    const hints = [];
    let current = node;
    let depth = 0;

    while (current && depth < 4) {
      if (current.nodeType === Node.ELEMENT_NODE) {
        hints.push(
          current.getAttribute("data-testid") || "",
          current.getAttribute("aria-label") || "",
          typeof current.className === "string" ? current.className : ""
        );
      }
      current = current.parentElement;
      depth += 1;
    }

    return hints.join(" ").toLowerCase();
  }

  function inferCopilotFallbackAuthor(node, textContent, index) {
    const hints = collectAttributeHints(node);
    if (/(^|[\s_-])(user|human|prompt|query)([\s_-]|$)/.test(hints)) {
      return "You";
    }
    if (/(^|[\s_-])(assistant|bot|copilot|response|answer)([\s_-]|$)/.test(hints)) {
      return "Copilot";
    }

    if (/^you[\s:,-]/i.test(textContent)) {
      return "You";
    }
    if (/^copilot[\s:,-]/i.test(textContent)) {
      return "Copilot";
    }

    return index % 2 === 0 ? "You" : "Copilot";
  }

  function isLikelyCopilotMessageText(textContent) {
    if (!textContent) {
      return false;
    }

    const normalized = textContent.trim();
    const lower = normalized.toLowerCase();
    const blockedExact = new Set([
      "said",
      "message copilot",
      "open sidebar",
      "new chat",
      "discover",
      "search",
      "labs",
      "imagine",
      "library"
    ]);

    if (blockedExact.has(lower)) {
      return false;
    }

    if (
      /^attach files, connect apps, or make something with copilot\.?$/i.test(normalized) ||
      /^message exceeds \d+ characters\.?$/i.test(normalized) ||
      /^go to copilot home page$/i.test(normalized)
    ) {
      return false;
    }

    return true;
  }

  function collapseAdjacentCopilotFallbackMirrors(messages, adapter) {
    const normalize = app.utils.normalizeWhitespace;
    const collapsed = [];

    messages.forEach((message) => {
      const normalizedContent = normalize(message?.content || "");
      if (!normalizedContent) {
        return;
      }

      const previous = collapsed[collapsed.length - 1];
      if (!previous) {
        collapsed.push(message);
        return;
      }

      const previousContent = normalize(previous.content || "");
      if (previousContent !== normalizedContent) {
        collapsed.push(message);
        return;
      }

      const previousIsAssistant = previous.author === adapter.assistantLabel;
      const currentIsAssistant = message.author === adapter.assistantLabel;

      if (previousIsAssistant === currentIsAssistant) {
        collapsed.push(message);
      } else if (currentIsAssistant) {
        collapsed[collapsed.length - 1] = message;
      }
    });

    return collapsed;
  }

  const adapters = [
    {
      id: "chatgpt",
      turnSelector: "[data-message-author-role]",
      hostPatterns: ["chatgpt.com"],
      displayName: "ChatGPT",
      userLabel: "You",
      assistantLabel: "ChatGPT",
      preferStateExtraction: true,
      headerCleanupPatterns: [/^(ChatGPT|You)(?::|\n)\s*/i],
      titleSelectors: ["[data-testid='chat-title']", "title", "main > h1"],
      preferredScrollSelectors: [
        "main",
        "[role='main']",
        "article",
        "[data-testid^='conversation-turn-']"
      ],
      excludedScrollSelectors: [
        "nav",
        "aside",
        "[data-testid*='history']",
        "[data-testid*='sidebar']",
        "[class*='sidebar']"
      ],
      strategies: [
        {
          id: "role-attributes",
          messageSelectors: ["[data-message-author-role]", "[data-testid^='conversation-turn-']"],
          contentSelectors: [".prose", "[data-message-author-role]"]
        },
        {
          id: "article-blocks",
          messageSelectors: ["article"],
          contentSelectors: [".prose", "article"]
        },
        {
          id: "generic-articles",
          messageSelectors: ["[role='article']"],
          contentSelectors: [".prose", "[role='article']"]
        }
      ],
      fetchConversation: chatGPTRequest,
      async extractFromState(globalObject, _signal, options = {}) {
        const result = extractChatGptStateMessages(globalObject, options);
        return {
          strategyId: "chatgpt-state",
          ...result,
          score: result.messages.length * 18
        };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        const role =
          messageNode.getAttribute("data-message-author-role") ||
          authorElement?.getAttribute("data-message-author-role") ||
          "";

        if (role === "user") {
          return "You";
        }

        if (role === "assistant") {
          return "ChatGPT";
        }

        if (/^you\b/i.test(textContent)) {
          return "You";
        }

        if (/chatgpt/i.test(textContent)) {
          return "ChatGPT";
        }

        return null;
      }
    },
    {
      id: "gemini",
      turnSelector: "user-query,model-response,.query-content,.model-response",
      hostPatterns: ["gemini.google.com"],
      displayName: "Gemini",
      userLabel: "You",
      assistantLabel: "Gemini",
      preferStateExtraction: true,
      headerCleanupPatterns: [
        /^(You said|Gemini said|Google Gemini|Draft \d+|View other drafts)(?::|\n)\s*/gi
      ],
      titleSelectors: [
        "[data-test-id='conversation'].is-active .title-text",
        "main h1",
        "[role='main'] h1",
        "main [data-test-id='conversation-title']",
        "main .conversation-title",
        "[data-test-id='conversation-title']",
        ".conversation-title",
        "title"
      ],
      preferredScrollSelectors: ["main", "[role='main']", ".conversation-container"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "semantic-tags",
          messageSelectors: ["user-query", "model-response"],
          contentSelectors: [".query-text", ".message-content", ".markdown", ".model-response-text"]
        },
        {
          id: "conversation-blocks",
          messageSelectors: [".query-content", ".model-response", "[role='article']"],
          contentSelectors: [
            ".query-text",
            ".message-content",
            ".message-content-inner",
            ".markdown"
          ]
        },
        {
          id: "container-fallback",
          messageSelectors: [".conversation-container > div"],
          contentSelectors: [".query-text", ".markdown", ".message-content", "div"]
        }
      ],
      async extractFromState(globalObject) {
        const result = extractGeminiStateMessages(globalObject);
        return {
          strategyId: "gemini-state",
          ...result,
          score: result.messages.length * 18
        };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        if (
          messageNode.tagName === "USER-QUERY" ||
          messageNode.classList.contains("query-content")
        ) {
          return "You";
        }

        if (
          messageNode.tagName === "MODEL-RESPONSE" ||
          messageNode.classList.contains("model-response")
        ) {
          return "Gemini";
        }

        if (/you said/i.test(textContent)) {
          return "You";
        }

        if (/gemini/i.test(textContent)) {
          return "Gemini";
        }

        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "deepseek",
      hostPatterns: ["chat.deepseek.com"],
      displayName: "DeepSeek",
      userLabel: "You",
      assistantLabel: "DeepSeek",
      preferApiExtraction: true,
      headerCleanupPatterns: [/^(DeepSeek|You)(?::|\n)\s*/i],
      preferredScrollSelectors: ["main", "[role='main']", "[class*='chat']", "[class*='message']"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "deepseek-generic",
          messageSelectors: [
            "[class*='message']",
            "[class*='conversation'] [class*='item']",
            "[role='article']",
            "article"
          ],
          contentSelectors: [
            ".prose",
            ".markdown",
            "[class*='content']",
            "[class*='text']",
            "article"
          ]
        }
      ],
      async fetchConversation(globalObject, signal) {
        const { getCookieValue, flattenStateText } = app.utils;
        const sessionId = getDeepSeekSessionId(globalObject.location);
        const token = getDeepSeekToken(globalObject, getCookieValue);

        if (!sessionId) {
          throw new Error("DeepSeek session id not found in the current URL.");
        }

        if (!token) {
          throw new Error("DeepSeek auth token not available.");
        }

        const data = await providerRequest(
          globalObject,
          `https://chat.deepseek.com/api/v0/chat/history_messages?chat_session_id=${encodeURIComponent(sessionId)}`,
          signal,
          makeDeepSeekHeaders(globalObject, token)
        );
        const rawMessages = data?.data?.biz_data?.chat_messages || [];
        const messages = rawMessages
          .map((message) => {
            const author = inferDeepSeekApiAuthor(message);
            const content = (
              flattenStateText(message?.content) ||
              flattenStateText(message?.message) ||
              flattenStateText(message?.text) ||
              flattenStateText(message)
            ).trim();

            return {
              author,
              content,
              ...metadata(
                message.message_id,
                message.parent_id,
                message.model,
                message.inserted_at
              ),
              strategy: "deepseek-api"
            };
          })
          .filter((message) => message.content);

        return {
          strategyId: "deepseek-api",
          partial:
            Boolean(data?.data?.biz_data?.has_more) || messages.length !== rawMessages.length,
          messages,
          score: messages.length * 20
        };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        if (messageNode.matches("[data-role='user'], [data-author='user']")) {
          return "You";
        }

        if (messageNode.matches("[data-role='assistant'], [data-author='assistant']")) {
          return "DeepSeek";
        }

        if (/^you\b/i.test(textContent)) {
          return "You";
        }

        if (/deepseek/i.test(textContent)) {
          return "DeepSeek";
        }

        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "grok",
      hostPatterns: ["grok.com"],
      displayName: "Grok",
      userLabel: "You",
      assistantLabel: "Grok",
      headerCleanupPatterns: [/^(Grok|You)(?::|\n)\s*/i],
      preferredScrollSelectors: [
        "#last-reply-container",
        "main",
        "[role='main']",
        "[class*='message']"
      ],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "grok-bubbles",
          messageSelectors: [
            "div.message-bubble",
            "#last-reply-container > *",
            "[class*='conversation'] > [class*='message']",
            "article"
          ],
          contentSelectors: [
            ".prose",
            ".markdown",
            "[class*='message-content']",
            "[class*='content']",
            "article"
          ]
        },
        {
          id: "grok-generic",
          messageSelectors: [
            "[role='article']",
            "[data-role][class*='message']",
            "[data-author][class*='message']",
            ".message-bubble"
          ],
          contentSelectors: [".prose", ".markdown", "[class*='content']", "[role='article']"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        if (
          messageNode.matches(
            "[data-role='user'], [data-author='user'], [class*='user'], [data-testid='user-message']"
          )
        ) {
          return "You";
        }

        if (
          messageNode.matches(
            "[data-role='assistant'], [data-author='assistant'], [class*='assistant'], [class*='grok']"
          )
        ) {
          return "Grok";
        }

        if (/^you\b/i.test(textContent)) {
          return "You";
        }

        if (/grok/i.test(textContent)) {
          return "Grok";
        }

        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "perplexity",
      turnSelector:
        "[data-testid='user-message'],[data-testid='assistant-message'],.thread-message,[data-role='user'],[data-role='assistant'],[data-author='user'],[data-author='assistant']",
      hostPatterns: ["perplexity.ai", "www.perplexity.ai"],
      displayName: "Perplexity",
      userLabel: "You",
      assistantLabel: "Perplexity",
      preferPageExtraction: true,
      headerCleanupPatterns: [/^(Perplexity|You)(?::|\n)\s*/i],
      titleSelectors: ["h1", "main h1", "[data-testid='thread-title']", "title"],
      preferredScrollSelectors: [
        "main",
        "[role='main']",
        "[class*='thread']",
        "[class*='message']"
      ],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "perplexity-thread",
          messageSelectors: [
            "[data-testid='user-message']",
            "[data-testid='assistant-message']",
            ".thread-message",
            "[data-role='user']",
            "[data-role='assistant']",
            "[data-author='user']",
            "[data-author='assistant']",
            "article"
          ],
          contentSelectors: [
            ".prose",
            ".markdown",
            ".thread-message-content",
            "[class*='content']",
            "article"
          ]
        },
        {
          id: "perplexity-generic",
          messageSelectors: [
            "[data-role][class*='message']",
            "[data-author][class*='message']",
            "[role='article']"
          ],
          contentSelectors: [".prose", ".markdown", "[class*='content']", "[role='article']"]
        }
      ],
      async extractFromPage(globalObject) {
        // Do not reduce a full thread to one title and an answer.
        const hasTurns =
          app.utils
            .queryAll(globalObject.document, this.roles.user + ",.thread-message")
            .some((node) => !app.utils.isExcluded(node)) ||
          app.utils
            .queryAll(globalObject.document, this.roles.assistant)
            .filter((node) => !app.utils.isExcluded(node)).length > 1;
        const messages = hasTurns ? [] : extractPerplexityPageMessages(globalObject.document, this);
        return {
          strategyId: "perplexity-page",
          partial: true,
          messages,
          score: messages.length * 16
        };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        if (
          messageNode.matches(
            "[data-role='user'], [data-author='user'], [class*='user'], [data-testid='user-message']"
          )
        ) {
          return "You";
        }

        if (
          messageNode.matches(
            "[data-role='assistant'], [data-author='assistant'], [class*='assistant'], [class*='perplexity'], [data-testid='assistant-message']"
          )
        ) {
          return "Perplexity";
        }

        if (/^you\b/i.test(textContent)) {
          return "You";
        }

        if (/perplexity/i.test(textContent)) {
          return "Perplexity";
        }

        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "claude",
      turnSelector:
        "[data-testid='user-message'],[data-testid='assistant-message'],[data-testid='chat-message'],.font-claude-message",
      hostPatterns: ["claude.ai"],
      displayName: "Claude",
      userLabel: "You",
      assistantLabel: "Claude",
      preferApiExtraction: true,
      headerCleanupPatterns: [/^(Claude|You)(?::|\n)\s*/i],
      titleSelectors: [
        "[data-testid='chat-title-button']",
        "[data-testid='page-header']",
        "header h1",
        "title"
      ],
      preferredScrollSelectors: ["main", "[role='main']", "[data-testid='chat-message']"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "testid-selectors",
          messageSelectors: [
            "[data-testid='user-message']",
            "[data-testid='assistant-message']",
            "[data-testid='chat-message']",
            "[data-is-streaming='true']",
            ".font-claude-message"
          ],
          contentSelectors: [
            ".grid-cols-1",
            ".prose",
            ".whitespace-pre-wrap",
            "[data-testid='message-content']",
            "[data-is-streaming]",
            ".font-claude-message"
          ]
        },
        {
          id: "claude-layout",
          messageSelectors: [
            ".font-claude-message",
            "[data-testid='chat-message']",
            "[data-is-streaming='true']",
            "main article"
          ],
          contentSelectors: [
            ".grid-cols-1",
            ".prose",
            ".whitespace-pre-wrap",
            "[data-testid='message-content']",
            ".font-claude-message"
          ]
        },
        {
          id: "generic-articles",
          messageSelectors: ["article", "[role='article']"],
          contentSelectors: [".prose", "article", "[role='article']"]
        }
      ],
      async fetchConversation(globalObject, signal) {
        const chatId = globalObject.location.pathname.match(/^\/chat\/([\w-]{1,128})\/?$/)?.[1];
        const orgId = app.utils.getCookieValue("lastActiveOrg");
        if (!chatId || !/^[\w-]{1,128}$/.test(orgId)) throw Error("Missing identifiers");
        const data = await providerRequest(
          globalObject,
          `https://claude.ai/api/organizations/${orgId}/chat_conversations/${chatId}?tree=True&rendering_mode=messages&render_all_tools=true`,
          signal
        );
        return normalizeClaude(data, chatId, "claude-api");
      },
      async extractFromState(globalObject) {
        const chatId = globalObject.location.pathname.match(/^\/chat\/([\w-]{1,128})\/?$/)?.[1];
        if (!chatId) return { messages: [] };
        const candidates = app.utils
          .collectStatePayloads(globalObject)
          .map(({ value }) => value.props?.pageProps?.conversation || value.conversation)
          .filter((row) => row?.uuid === chatId && Array.isArray(row.chat_messages));
        return candidates.length === 1
          ? normalizeClaude(candidates[0], chatId, "claude-state")
          : { messages: [] };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        const { matchesAnySelector } = app.utils;
        const testId = messageNode.getAttribute("data-testid") || "";

        if (testId === "user-message") {
          return "You";
        }

        if (testId === "assistant-message") {
          return "Claude";
        }

        if (messageNode.closest("[data-testid='user-message']")) {
          return "You";
        }

        if (
          matchesAnySelector(messageNode, [
            "[data-testid='assistant-message']",
            "[data-testid='chat-message']",
            "[data-is-streaming='true']",
            ".font-claude-message"
          ])
        ) {
          return "Claude";
        }

        if (/^you\b/i.test(textContent)) {
          return "You";
        }

        if (/claude/i.test(textContent)) {
          return "Claude";
        }

        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "mistral",
      turnSelector: ".bg-subtle,.prose",
      hostPatterns: ["chat.mistral.ai"],
      displayName: "Mistral",
      userLabel: "You",
      assistantLabel: "Mistral",
      headerCleanupPatterns: [/^(Mistral|You)(?::|\n)\s*/i],
      preferredScrollSelectors: ["main", "[role='main']", "div.flex.flex-col.gap-2"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "prose-bubbles",
          messageSelectors: ["div.flex.flex-col.gap-2", "div.prose", "div.bg-subtle"],
          contentSelectors: [".prose", "div.bg-subtle"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        if (messageNode.classList.contains("prose") || messageNode.querySelector(".prose")) {
          return "Mistral";
        }
        if (messageNode.classList.contains("bg-subtle")) {
          return "You";
        }
        if (/^you\b/i.test(textContent)) {
          return "You";
        }
        if (/mistral/i.test(textContent)) {
          return "Mistral";
        }
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "huggingchat",
      hostPatterns: ["huggingface.co/chat"],
      displayName: "HuggingChat",
      userLabel: "You",
      assistantLabel: "HuggingChat",
      headerCleanupPatterns: [/^(HuggingChat|You)(?::|\n)\s*/i],
      preferredScrollSelectors: ["main", "[role='main']", "div.group.relative.flex"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "data-message-role",
          messageSelectors: ["div[data-message-role]"],
          contentSelectors: [".prose", ".markdown-body", ".whitespace-break-spaces"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        const role = messageNode.getAttribute("data-message-role");
        if (role === "user") return "You";
        if (role === "assistant") return "HuggingChat";
        if (/^you\b/i.test(textContent)) return "You";
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "meta-ai",
      hostPatterns: ["meta.ai"],
      displayName: "Meta AI",
      userLabel: "You",
      assistantLabel: "Meta AI",
      headerCleanupPatterns: [/^(Meta AI|You)(?::|\n)\s*/i],
      preferredScrollSelectors: [
        "main",
        "[role='main']",
        "article[data-testid^='conversation-turn-']"
      ],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "data-turn",
          messageSelectors: ["article[data-testid^='conversation-turn-']", "[data-turn]"],
          contentSelectors: ["div[dir='auto']", ".markdown", ".prose"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        const turn =
          messageNode.getAttribute("data-turn") ||
          messageNode.querySelector("[data-turn]")?.getAttribute("data-turn");
        if (turn === "user") return "You";
        if (turn === "assistant") return "Meta AI";
        if (/^you\b/i.test(textContent)) return "You";
        if (/meta ai/i.test(textContent)) return "Meta AI";
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "poe",
      hostPatterns: ["poe.com"],
      displayName: "Poe",
      userLabel: "You",
      assistantLabel: "Poe",
      headerCleanupPatterns: [/^(Poe|You)(?::|\n)\s*/i],
      preferredScrollSelectors: [
        "main",
        "[role='main']",
        "[class^='ChatMessagesView_messageTuple']"
      ],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "class-prefix",
          messageSelectors: [
            "[class^='ChatMessage_chatMessage']",
            "[class^='Message_botMessageBubble']",
            "[class^='Message_humanMessageBubble']"
          ],
          contentSelectors: ["[class^='Message_selectableText']", ".prose", ".markdown"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        if (
          messageNode.querySelector("[class^='Message_botMessageBubble']") ||
          messageNode.matches("[class^='Message_botMessageBubble']")
        ) {
          return "Poe";
        }
        if (
          messageNode.querySelector("[class^='Message_humanMessageBubble']") ||
          messageNode.matches("[class^='Message_humanMessageBubble']")
        ) {
          return "You";
        }
        if (/^you\b/i.test(textContent)) return "You";
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "copilot",
      hostPatterns: ["copilot.microsoft.com", "bing.com/chat", "www.bing.com/chat"],
      displayName: "Copilot",
      userLabel: "You",
      assistantLabel: "Copilot",
      preferPageExtraction: true,
      headerCleanupPatterns: [/^(Copilot|You)\s+said[\s:,-]*/i, /^(Copilot|You)(?::|\n)\s*/i],
      titleSelectors: [
        "[data-testid='conversation-title']",
        "[data-testid='chat-title']",
        "[data-testid='thread-title']",
        "[data-testid*='conversation-title']",
        "[data-testid*='chat-title']",
        "[data-testid*='thread-title']",
        "[href*='/chats/'][aria-current='page'] span",
        "[href*='/chats/'][aria-current='page']",
        "[href*='/chats/'][aria-selected='true'] span",
        "[href*='/chats/'][aria-selected='true']",
        "[data-testid*='history'] [aria-current='page'] span",
        "[data-testid*='history'] [aria-current='page']",
        "[data-testid*='history'] [aria-selected='true'] span",
        "[data-testid*='history'] [aria-selected='true']",
        "button[aria-current='page'] span",
        "button[aria-current='page']",
        "button[aria-selected='true'] span",
        "button[aria-selected='true']",
        "nav [aria-current='page'] span",
        "nav [aria-current='page']",
        "main h1",
        "title"
      ],
      titleIgnorePatterns: [
        /^copilot$/i,
        /^new chat$/i,
        /^microsoft copilot: your ai companion$/i,
        /^copilot: your ai companion$/i
      ],
      preferredScrollSelectors: ["main", "[role='main']", "cib-serp", "cib-conversation"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "shadow-dom",
          messageSelectors: ["cib-message"],
          contentSelectors: ["cib-shared", ".prose", ".markdown", "div", "p"]
        }
      ],
      async extractFromPage(globalObject) {
        const { queryAllDeep, firstMatchDeep, getCleanText } = app.utils;
        const messages = [];
        const mainRoot = globalObject.document.querySelector("main") || globalObject.document.body;
        const fallbackSelectors = [
          "[data-testid*='message']",
          "[data-testid*='Message']",
          "[data-testid*='turn']",
          "article",
          "[role='article']"
        ];
        const selectorGroups = {
          cibMessage: ["cib-message"],
          sharedContent: ["cib-shared"],
          articleLike: ["article", "[role='article']"],
          testIdMessage: [
            "[data-testid*='message']",
            "[data-testid*='Message']",
            "[data-testid*='turn']"
          ],
          promptLike: [
            "textarea[data-testid='composer-input']",
            "#userInput",
            "[placeholder*='Message Copilot']"
          ]
        };
        const candidateCounts = Object.fromEntries(
          Object.entries(selectorGroups).map(([key, selectors]) => [
            key,
            queryAllDeep(globalObject.document, selectors).length
          ])
        );
        const messageNodes = queryAllDeep(mainRoot, ["cib-message"]);

        messageNodes.forEach((node) => {
          const type = node.getAttribute("type");
          const author = type === "bot" ? "Copilot" : type === "user" ? "You" : "Copilot";

          const contentNode = firstMatchDeep(node, ["cib-shared", "div", "p"]) || node;
          const content = getCleanText(contentNode, this);

          if (content) {
            const message = {
              author,
              content,
              strategy: "copilot-shadow"
            };
            messages.push(message);
          }
        });

        if (messages.length === 0) {
          const fallbackNodes = queryAllDeep(mainRoot, fallbackSelectors).filter((node) => {
            if (!node.closest("main")) {
              return false;
            }
            if (node.closest("nav, aside, [role='navigation'], [data-testid='composer']")) {
              return false;
            }
            if (node.parentElement?.closest(fallbackSelectors.join(", "))) {
              return false;
            }
            return true;
          });

          fallbackNodes.forEach((node, index) => {
            const content = getCleanText(node, this);

            if (!isLikelyCopilotMessageText(content)) {
              return;
            }

            const message = {
              author: inferCopilotFallbackAuthor(node, content, index),
              content,
              strategy: "copilot-fallback"
            };
            messages.push(message);
          });
        }

        const normalizedMessages = messages.some(
          (message) => message.strategy === "copilot-fallback"
        )
          ? collapseAdjacentCopilotFallbackMirrors(messages, this)
          : messages;

        return {
          strategyId: normalizedMessages.some((message) => message.strategy === "copilot-fallback")
            ? "copilot-fallback"
            : "copilot-shadow",
          messages: normalizedMessages,
          score: normalizedMessages.length * 15,
          diagnostics: {
            candidateCounts
          }
        };
      },
      inferAuthor(messageNode, authorElement, textContent) {
        const type = messageNode.getAttribute("type");
        if (type === "bot") return "Copilot";
        if (type === "user") return "You";
        if (/^you\b/i.test(textContent)) return "You";
        if (/copilot/i.test(textContent)) return "Copilot";
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "phind",
      hostPatterns: ["phind.com"],
      displayName: "Phind",
      userLabel: "You",
      assistantLabel: "Phind",
      headerCleanupPatterns: [/^(Phind|You)(?::|\n)\s*/i],
      preferredScrollSelectors: ["main", "[role='main']", "[data-testid='home-container']"],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "aria-labels",
          messageSelectors: [
            "div[aria-label='User Message']",
            "div[aria-label='Phind Response']",
            "div.user-message-container",
            "div.phind-response-container"
          ],
          contentSelectors: [".prose", ".markdown", "div.message-text"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        const label = messageNode.getAttribute("aria-label") || "";
        if (label.includes("User")) return "You";
        if (label.includes("Phind")) return "Phind";
        if (messageNode.classList.contains("user-message-container")) return "You";
        if (messageNode.classList.contains("phind-response-container")) return "Phind";
        if (/^you\b/i.test(textContent)) return "You";
        return authorElement?.textContent?.trim() || null;
      }
    },
    {
      id: "you",
      hostPatterns: ["you.com", "www.you.com"],
      displayName: "You.com",
      userLabel: "You",
      assistantLabel: "You.com",
      headerCleanupPatterns: [/^(You\.com|You)(?::|\n)\s*/i],
      preferredScrollSelectors: [
        "main",
        "[role='main']",
        "#chatHistory",
        "[data-testid='chat-history-list']"
      ],
      excludedScrollSelectors: ["nav", "aside", "[class*='sidebar']"],
      strategies: [
        {
          id: "data-testids",
          messageSelectors: [
            "[data-testid='youchat-answer']",
            "[data-testid='youchat-user-query']"
          ],
          contentSelectors: [".markdown-body", ".prose", "p", "div"]
        }
      ],
      inferAuthor(messageNode, authorElement, textContent) {
        const testid = messageNode.getAttribute("data-testid") || "";
        if (testid.includes("user-query")) return "You";
        if (testid.includes("answer")) return "You.com";
        if (/^you\b/i.test(textContent)) return "You";
        return authorElement?.textContent?.trim() || null;
      }
    }
  ];

  // Emit only locally assigned categories. A caught fetch error, status text,
  // JSON body or parser exception may itself contain a credential or private URL.
  class ProviderFailure extends Error {
    constructor(reason, status) {
      super("Provider unavailable");
      this.code = reason;
      if (Number.isInteger(status) && status >= 100 && status <= 599) this.status = status;
    }
  }

  // Enforce the decoded byte limit as well as advertised Content-Length.
  // A single shared budget covers all pages from a paginated conversation.
  async function providerRequest(
    globalObject,
    url,
    signal,
    headers,
    budget = { remaining: 64 * 1024 * 1024 },
    received
  ) {
    if (new URL(url).origin !== globalObject.location.origin) throw new ProviderFailure("route");
    if (signal.aborted) throw new ProviderFailure("aborted");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 12_000);
    let status;
    let decoding = false;
    try {
      const response = await globalObject.fetch(url, {
        method: "GET",
        mode: "same-origin",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        headers
      });
      if (Number.isInteger(response.status) && response.status >= 100 && response.status <= 599)
        status = response.status;
      if (response.redirected || (response.url && response.url !== url))
        throw new ProviderFailure("redirect", status);
      if (!response.ok) throw new ProviderFailure("http", status);
      if (Number(response.headers?.get("content-length")) > budget.remaining)
        throw new ProviderFailure("size", status);
      received?.(status);
      if (!response.body?.getReader) {
        decoding = true;
        return await response.json();
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let json = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        budget.remaining -= value.byteLength;
        if (budget.remaining < 0) throw new ProviderFailure("size", status);
        if (controller.signal.aborted) throw new ProviderFailure("aborted", status);
        json += decoder.decode(value, { stream: true });
      }
      decoding = true;
      return JSON.parse(json + decoder.decode());
    } catch (error) {
      if (controller.signal.aborted)
        throw new ProviderFailure(signal.aborted ? "aborted" : "timeout", status);
      if (error instanceof ProviderFailure) throw error;
      throw new ProviderFailure(decoding ? "json" : "network", status);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      controller.abort();
    }
  }

  // Only accept one explicit conversation envelope. Never walk arbitrary
  // account state or infer identity from the path alone.
  function scopedConversation(raw, id) {
    const matches = [raw, raw?.conversation, raw?.data, raw?.data?.conversation].filter(
      (v) => v && typeof v === "object" && (v.mapping || Array.isArray(v.messages))
    );
    if (matches.length > 1) throw new ProviderFailure("ambiguous");
    const chat = matches[0] ?? raw;
    const ids = [chat?.conversation_id, chat?.conversationId, chat?.id].filter((v) => v != null);
    if (!ids.length || ids.some((v) => v !== id)) throw new ProviderFailure("identity");
    for (const wrapper of [raw, raw?.data]) {
      if (!wrapper || wrapper === chat) break;
      if (
        [wrapper.conversation_id, wrapper.conversationId, wrapper.id].some(
          (v) => v != null && v !== id
        )
      )
        throw new ProviderFailure("identity");
    }
    if (!matches.length) throw new ProviderFailure("shape");
    return chat;
  }

  function parseConversation(chat, id, strategy, options, anonymous = false) {
    let result;
    try {
      result = app.parseChatGPT(chat, id, strategy, anonymous);
    } catch (error) {
      const reason = ["shape", "identity", "ancestry", "duplicate", "size"].includes(error?.code)
        ? error.code
        : "shape";
      options.onTrace?.({ step: "parse", outcome: "invalid", reason });
      throw new ProviderFailure(reason);
    }
    const count = result.messages.length;
    const outcome = !count ? "empty" : result.partial ? "partial" : "ok";
    const reason = result.historyPartial ? "incomplete" : !result.branch ? "unverified" : undefined;
    options.onTrace?.({ step: "parse", outcome, count, ...(reason ? { reason } : {}) });
    return result;
  }

  // This is the site's undocumented, same-origin read path. No site token is
  // retained beyond this single capture or sent across the extension port.
  async function chatGPTRequest(scope, signal, options = {}) {
    const target = scope.location.href;
    const origin = "https://chatgpt.com";
    const id = scope.location.pathname.match(/^\/(?:g\/[^/]+\/)?c\/([\w-]{1,160})\/?$/)?.[1];
    const trace = (step, outcome, status, reason, count) =>
      options.onTrace?.({
        step,
        outcome,
        ...(status ? { status } : {}),
        ...(reason ? { reason } : {}),
        ...(count != null ? { count } : {})
      });
    if (!id || scope.location.origin !== origin || typeof scope.fetch !== "function") {
      trace(
        "session",
        "skipped",
        undefined,
        !id || scope.location.origin !== origin ? "route" : "unavailable"
      );
      return { messages: [] };
    }
    const deadline = Date.now() + 60_000;
    function guard() {
      if (signal.aborted) throw new ProviderFailure("aborted");
      if (scope.location.href !== target) throw new ProviderFailure("changed");
      if (Date.now() > deadline) throw new ProviderFailure("timeout");
    }
    const budget = { remaining: 64 * 1024 * 1024 };
    let headers = { accept: "application/json" };
    let pageStatus;
    const get = async (step, path) => {
      let status;
      try {
        guard();
        const raw = await providerRequest(
          scope,
          origin + path,
          signal,
          headers,
          step === "session" ? { remaining: 256 * 1024 } : budget,
          (code) => {
            status = code;
          }
        );
        guard();
        if (step === "session") {
          const accessToken = raw?.accessToken;
          if (typeof accessToken !== "string" || !/^[\w.~/+=-]{1,32768}$/.test(accessToken))
            throw new ProviderFailure("missing-auth");
          headers = { ...headers, authorization: "Bearer " + accessToken };
          trace("session", "ok", status);
          return;
        }
        const chat = scopedConversation(raw, id);
        if (step === "pages") pageStatus = status;
        else trace(step, "ok", status);
        return chat;
      } catch (error) {
        const failure =
          error instanceof ProviderFailure ? error : new ProviderFailure("unavailable");
        const invalid = ["shape", "identity", "ambiguous", "json", "missing-auth"].includes(
          failure.code
        );
        trace(step, invalid ? "invalid" : "failed", failure.status ?? status, failure.code);
        throw failure;
      }
    };
    await get("session", "/api/auth/session");
    const pages = "/backend-api/conversations/" + id + "?num_turns=100";
    let chat;
    let paged = false;
    try {
      chat = await get("detail", "/backend-api/conversation/" + id);
    } catch (error) {
      // A rollout can retire the single-detail representation or return an
      // ID-scoped envelope with neither mapping nor messages. Do not retry
      // authorization, throttling, identity mismatches or network failures.
      if (
        !(error.code === "http" && [404, 405, 410].includes(error.status)) &&
        error.code !== "shape"
      )
        throw error;
      chat = await get("pages", pages);
      paged = true;
    }
    if (chat.mapping && !paged) {
      let result;
      try {
        result = parseConversation(chat, id, "chatgpt-api", options);
      } catch (error) {
        if (!["shape", "ancestry"].includes(error.code)) throw error;
      }
      if (result?.messages.length) return reconcileDocuments(scope, result, options);
      // One independent representation for an unreadable or empty graph.
      chat = await get("pages", pages);
      paged = true;
    }
    if (!chat.mapping && Array.isArray(chat.messages) && chat.page_info?.has_previous_page) {
      const cursors = new Set();
      const key = (entry) => entry?.message?.id ?? entry?.id;
      const ids = new Set(chat.messages.map(key));
      if (ids.size !== chat.messages.length || ids.has(undefined)) {
        trace("pages", "invalid", pageStatus, "duplicate");
        throw new ProviderFailure("duplicate");
      }
      const batches = [chat.messages];
      options.onStage?.("older");
      let page = chat;
      let reason;
      while (page.page_info?.has_previous_page === true) {
        const cursor = page.page_info.start_cursor;
        if (
          typeof cursor !== "string" ||
          !/^[\w.+/=:~-]{1,512}$/.test(cursor) ||
          cursors.has(cursor)
        ) {
          reason = "cursor";
          break;
        }
        if (batches.length >= 40 || ids.size >= 100_000) {
          reason = "limit";
          break;
        }
        cursors.add(cursor);
        options.onProgress?.({ messageCount: ids.size, status: "older" });
        let older;
        try {
          older = await get("pages", pages + "&before=" + encodeURIComponent(cursor));
        } catch {
          guard();
          reason = "incomplete";
          break;
        }
        if (
          !Array.isArray(older.messages) ||
          !older.messages.length ||
          older.messages.some((m) => !key(m))
        ) {
          reason = "shape";
          break;
        }
        const previousLeaf = older.current_node ?? older.currentNode;
        const leaf = chat.current_node ?? chat.currentNode;
        if (leaf && previousLeaf && previousLeaf !== leaf) {
          reason = "ancestry";
          break;
        }
        // A shared page boundary must be an ordered suffix and prefix.
        // Arbitrary intersections can signal a branch switch or cursor gap.
        const boundary = older.messages.findIndex((m) => ids.has(key(m)));
        if (
          boundary !== -1 &&
          older.messages.slice(boundary).some((m, i) => key(m) !== key(batches.at(-1)[i]))
        ) {
          reason = "overlap";
          break;
        }
        const fresh = boundary === -1 ? older.messages : older.messages.slice(0, boundary);
        if (new Set(fresh.map(key)).size !== fresh.length) {
          reason = "duplicate";
          break;
        }
        if (!fresh.length || fresh.length + ids.size > 100_000) {
          reason = "limit";
          break;
        }
        for (const m of fresh) ids.add(key(m));
        batches.push(fresh);
        page = older;
      }
      chat.messages = batches.reverse().flat();
      chat.page_info = {
        ...chat.page_info,
        has_previous_page: page.page_info?.has_previous_page !== false
      };
      if (chat.page_info.has_previous_page) reason ??= "incomplete";
      trace("pages", reason ? "partial" : "ok", pageStatus, reason, batches.length);
    } else if (paged) trace("pages", "ok", pageStatus, undefined, 1);
    guard();
    return reconcileDocuments(scope, parseConversation(chat, id, "chatgpt-api", options), options);
  }

  const idSelector =
    "[data-message-id],[data-content-search-message-ids],[data-chatgpt-search-message-ids]";
  function directIds(node) {
    const ids = new Set();
    for (const key of [
      "data-message-id",
      "data-content-search-message-ids",
      "data-chatgpt-search-message-ids"
    ]) {
      const value = node.getAttribute(key)?.trim();
      if (!value) continue;
      if (value.length > 4096) return [];
      let parts;
      if (value.startsWith("[")) {
        try {
          parts = JSON.parse(value);
        } catch {
          return [];
        }
      } else parts = value.split(/[,\s]+/);
      if (!Array.isArray(parts) || !parts.length || parts.length > 64) return [];
      for (const token of parts) {
        if (typeof token !== "string" || !/^[\w-]{1,160}$/.test(token)) return [];
        ids.add(token);
      }
    }
    return Array.from(ids);
  }

  // Grouped IDs can help validate a visible order. They are never authority
  // to choose which member owns an editor or a citation.
  function turnIds(node) {
    if (!node) return [];
    if (node.matches(idSelector)) return directIds(node);
    const ids = new Set();
    for (const child of node.querySelectorAll(idSelector)) {
      if (app.utils.isExcluded(child)) continue;
      const childIds = directIds(child);
      if (!childIds.length) return [];
      for (const id of childIds) ids.add(id);
      if (ids.size > 64) return [];
    }
    return Array.from(ids);
  }
  function turnId(node) {
    const ids = turnIds(node);
    return ids.length === 1 ? ids[0] : undefined;
  }

  // The parser tracks missing text ranges in UTF-16. Apply simultaneous
  // replacements in source order so a longer editor cannot shift a later
  // code fence, revision or other document into the wrong span.
  function patchWriting(row, slots, rendered, visible, limit) {
    const missing = slots.filter((slot) => !slot.available);
    if (!missing.length || !rendered.length) return;
    const replacements = new Map();
    const byId = new Map();
    for (const block of rendered) {
      if (block.blockId) byId.set(block.blockId, byId.has(block.blockId) ? null : block);
    }
    const ids = new Set(slots.map((slot) => slot.id));
    let length = row.content.length;
    for (const slot of missing) {
      const singleton = slots.length === 1 && rendered.length === 1;
      const block =
        singleton && (!slot.id || !rendered[0].blockId)
          ? rendered[0]
          : slot.id && ids.size === slots.length
            ? byId.get(slot.id)
            : undefined;
      if (!block) continue;
      const body = visible.slice(block.start, block.end);
      if (!body.trim()) continue;
      length += body.length - (slot.end - slot.start);
      if (length > limit) throw new ProviderFailure("size");
      replacements.set(slot, body);
    }
    if (!replacements.size) return;
    let delta = 0,
      previous = 0;
    const chunks = [];
    const ranges = [...slots, ...(row.rich || [])].sort((a, b) => a.start - b.start);
    const added = [];
    for (const range of ranges) {
      const text = replacements.get(range);
      const start = range.start + delta;
      if (text === undefined) {
        range.start = start;
        range.end += delta;
        continue;
      }
      chunks.push(row.content.slice(previous, range.start), text);
      previous = range.end;
      const end = start + text.length;
      delta = end - previous;
      range.start = start;
      range.end = end;
      range.available = true;
      added.push({ kind: "writing", start, end });
    }
    chunks.push(row.content.slice(previous));
    row.content = chunks.join("");
    (row.rich ??= []).push(...added);
    if (!row.unmatchedWriting && slots.every((slot) => slot.available))
      row.omissions = row.omissions?.filter((code) => code !== "writing");
  }

  function addCitations(row, links, limit) {
    const seen = new Set();
    for (const { target, title } of links || []) {
      if (seen.has(target) || row.content.includes(target)) continue;
      seen.add(target);
      // The DOM reader already rejected credentials and dropped query fields.
      // Keep the label on a single line and do not visit the target.
      const label =
        title
          .slice(0, 160)
          .replace(/[[\]\\<>\r\n]/g, " ")
          .trim() || "Source";
      const suffix = "\n\n[" + label + "](" + target + ")";
      if (row.content.length + suffix.length > limit) throw new ProviderFailure("size");
      row.content += suffix;
    }
  }

  const documentKinds = new Set(["writing", "document", "artifact", "canvas"]);
  function mergeDocuments(row, host, adapter, limit) {
    const details = {};
    const visible = app.utils.getCleanText(host, adapter, details);
    const rendered = details.rich?.filter((item) => documentKinds.has(item.kind)) || [];
    if (rendered.length > 4096 || details.attachments?.length > 512)
      throw new ProviderFailure("size");
    const slots = row.writingSlots || [];
    const writing = rendered.filter((item) => item.kind === "writing");
    patchWriting(row, slots, writing, visible, limit);
    const provided = row.rich?.filter((item) => documentKinds.has(item.kind)) || [];
    // Prefer a saved revision over its rendered draft. Explicit slots locate
    // missing documents. A kind or array position alone cannot distinguish
    // multiple edits in one reply.
    const unmatched = provided.slice();
    let searchAt = 0;
    for (const { kind, start, end } of rendered) {
      if (kind === "writing" && slots.length) continue;
      const body = visible.slice(start, end);
      if (!body) continue;
      const match = unmatched.findIndex((item) => item.kind === kind);
      if (match >= 0) {
        searchAt = unmatched.splice(match, 1)[0].end;
        continue;
      }
      const index = row.content.indexOf(body, searchAt);
      if (index !== -1) {
        if (!row.rich?.some((entry) => entry.start < index + body.length && entry.end > index))
          (row.rich ??= []).push({ kind, start: index, end: index + body.length });
        searchAt = index + body.length;
        continue;
      }
      const offset = row.content.length + 2;
      if (offset + body.length > limit) throw new ProviderFailure("size");
      row.content += "\n\n" + body;
      (row.rich ??= []).push({ kind, start: offset, end: row.content.length });
      searchAt = row.content.length;
    }
    const omit = (code) => {
      if (!row.omissions?.includes(code)) (row.omissions ??= []).push(code);
    };
    if (
      slots.length &&
      (writing.length > slots.length ||
        (slots.every((slot) => slot.id) &&
          writing.some(
            (block) => block.blockId && !slots.some((slot) => slot.id === block.blockId)
          )))
    )
      omit("writing");
    row.rich?.sort((l, r) => l.start - r.start);
    for (const file of details.attachments || []) {
      if (!row.attachments?.some((other) => other.name === file.name))
        (row.attachments ??= []).push(file);
    }
    if (row.rich?.length > 4096 || row.attachments?.length > 512) throw new ProviderFailure("size");
    for (const code of details.omissions || []) {
      if (provided.some((item) => item.kind === code)) continue;
      omit(code);
    }
    addCitations(row, details.citations, limit);
  }

  // A detached editor, grouped turn or stale branch can have no trustworthy
  // owner. Report an omission on the capture instead of a guessed message.
  // An exact saved block ID can independently establish that its text exists.
  function unassignedWriting(scope, result, attributed) {
    const { writingSelector, writingBody, isExcluded } = app.utils;
    const rendered = scope.document.querySelectorAll(writingSelector);
    if (!rendered.length) return false;
    const saved = new Set();
    for (const row of result.messages)
      for (const slot of row.writingSlots || []) if (slot.id && slot.available) saved.add(slot.id);
    for (const surface of rendered) {
      if (surface.parentElement?.closest(writingSelector)) continue;
      if (isExcluded(surface, undefined, surface.matches(writingBody))) continue;
      let owner = surface;
      while (owner && !attributed.has(owner)) owner = owner.parentElement;
      if (owner) continue;
      const id =
        surface.getAttribute("data-writing-block-id") || surface.getAttribute("data-writing-block");
      if (!id || !saved.has(id)) return true;
    }
    return false;
  }

  // Resolve only message-scoped documents, never another draft or a global editor.
  function reconcileDocuments(scope, result, options = {}) {
    if (!result.messages.length || !app.utils.hasRichContent) return result;
    const adapter = app.platforms.findAdapter("chatgpt.com");
    const turns = app.utils.hasRichContent(scope.document)
      ? scope.document.querySelectorAll(idSelector)
      : [];
    const indexed = new Map();
    if (turns.length) for (const row of result.messages) if (row.id) indexed.set(row.id, row);
    const owners = new Map();
    const attributed = new WeakSet();
    let reason;
    for (const node of turns) {
      if (app.utils.isExcluded(node)) continue;
      const wrapper = node.closest(
        "[data-turn=assistant],[data-turn=user],[data-content-search-unit-key$=':assistant'],[data-chatgpt-search-unit-key$=':assistant'],[data-testid^='conversation-turn-']"
      );
      const host = wrapper && wrapper.querySelectorAll(idSelector).length === 1 ? wrapper : node;
      if (!app.utils.hasRichContent(host)) continue;
      const id = turnId(node);
      const row = indexed.get(id);
      if (!row) {
        reason = id ? "unmatched" : "ambiguous";
        continue;
      }
      const speaker =
        node.closest(adapter.turnSelector) ?? host.querySelector(adapter.turnSelector);
      const role =
        row.author === "You" ? "user" : row.author === "ChatGPT" ? "assistant" : undefined;
      if (!role || !speaker?.matches(adapter.roles[role])) {
        reason = "role";
        continue;
      }
      const opposite = adapter.roles[role === "user" ? "assistant" : "user"];
      if (
        (host.matches(idSelector) && turnId(host) !== id) ||
        host.matches(opposite) ||
        host.querySelector(opposite) ||
        Array.from(host.querySelectorAll(idSelector)).some((child) => turnId(child) !== id)
      ) {
        reason = "ambiguous";
        continue;
      }
      const existing = owners.get(id);
      if (existing === null || existing?.contains(host)) continue;
      if (existing && !host.contains(existing)) {
        owners.set(id, null);
        reason = "ambiguous";
        continue;
      }
      owners.set(id, host);
    }
    let count = 0;
    let remaining =
      64 * 1024 * 1024 - result.messages.reduce((sum, row) => sum + row.content.length, 0);
    for (const [id, host] of owners) {
      if (!host) continue;
      const row = indexed.get(id);
      const draft = {
        ...row,
        unmatchedWriting: row.unmatchedWriting,
        writingSlots: row.writingSlots?.map((entry) => ({ ...entry })),
        rich: row.rich?.map((entry) => ({ ...entry })),
        attachments: row.attachments?.slice(),
        omissions: row.omissions?.slice()
      };
      try {
        mergeDocuments(
          draft,
          host,
          adapter,
          Math.min(8 * 1024 * 1024, remaining + row.content.length)
        );
      } catch (error) {
        reason = error instanceof ProviderFailure ? error.code : "unavailable";
        if (!row.omissions?.includes("document")) (row.omissions ??= []).push("document");
        continue;
      }
      remaining -= draft.content.length - row.content.length;
      row.content = draft.content;
      for (const field of ["rich", "attachments", "omissions"]) {
        if (draft[field]?.length) row[field] = draft[field];
        else delete row[field];
      }
      if (row.writingSlots)
        row.writingSlots.splice(0, row.writingSlots.length, ...draft.writingSlots);
      if (row.rich?.some((block) => block.kind === "writing") || row.omissions?.includes("writing"))
        attributed.add(host);
      count++;
    }
    result.unassignedWriting = unassignedWriting(scope, result, attributed);
    if (result.unassignedWriting) reason ??= "no-id";
    const missing =
      result.unassignedWriting || result.messages.some((row) => row.omissions?.includes("writing"));
    result.partial = Boolean(
      result.unassignedWriting ||
      result.historyPartial ||
      result.messages.some((row) => row.omissions?.length)
    );
    options.onTrace?.({
      step: "documents",
      outcome: missing || reason ? "partial" : count ? "ok" : "skipped",
      count,
      ...(reason || missing ? { reason: reason ?? "missing-writing" } : {})
    });
    return result;
  }

  function normalizeClaude(data, chatId, strategy) {
    if (data.uuid && data.uuid !== chatId) throw Error("Mismatched conversation");
    let rows = data.chat_messages || [];
    if (!Array.isArray(rows) || rows.length > 100_000) throw Error("Unsupported conversation");
    const leaf = data.current_leaf_message_uuid;
    if (leaf) {
      const nodes = new Map(rows.map((row) => [row.uuid, row]));
      if (nodes.size !== rows.length) throw Error("Ambiguous conversation");
      rows = ancestry(nodes, leaf, (row) => row.parent_message_uuid);
    } else {
      const parents = rows.map((row) => row.parent_message_uuid).filter(Boolean);
      if (new Set(parents).size !== parents.length) throw Error("Unknown branch");
    }
    let partial = Boolean(data.has_more);
    const messages = [];
    for (const row of rows) {
      if (row.is_hidden) continue;
      if (!["assistant", "human", "user"].includes(row.sender)) {
        partial = true;
        continue;
      }
      const assistant = row.sender === "assistant";
      let content = "";
      const rich = [];
      const omissions = new Set();
      const attachments = [];
      function add(value, kind) {
        if (!value || typeof value !== "string") return;
        if (content) content += "\n\n";
        const start = content.length;
        content += value;
        if (kind) rich.push({ kind, start, end: content.length });
      }
      const read = (item, depth = 0) => {
        if (!item || item.is_hidden) return;
        if (item.type === "text") add(item.text);
        else if (item.type === "thinking") add(item.summary, "summary");
        else if (item.type === "tool_result" && depth < 4) {
          if (Array.isArray(item.content)) for (const child of item.content) read(child, depth + 1);
          else add(item.content);
        } else if (item.type === "tool_use" && typeof item.input?.content === "string") {
          add(
            app.utils.fence(item.input.content, item.input.language),
            item.name === "artifacts" ? "artifact" : "code"
          );
        } else if (item.type === "artifact" || item.type === "document") {
          const body = item.content || item.text;
          if (typeof body === "string" && body) add(body, item.type);
          else omissions.add(item.type);
        } else omissions.add("unsupported");
      };
      if (Array.isArray(row.content) && row.content.length)
        for (const item of row.content) read(item);
      else add(row.text);
      for (const file of [...(row.files || []), ...(row.attachments || [])]) {
        const name = file.file_name || file.name;
        if (typeof name === "string" && name.trim()) {
          const ref = { name: name.slice(0, 512) };
          if (Number.isSafeInteger(file.size) && file.size >= 0) ref.size = file.size;
          if (
            typeof file.mime_type === "string" &&
            /^[\w.+-]{1,64}\/[\w.+-]{1,96}$/.test(file.mime_type)
          )
            ref.mimeType = file.mime_type;
          attachments.push(ref);
          add("[File: " + ref.name + "]");
        }
        omissions.add("attachment");
      }
      if (row.stop_reason === "max_tokens" || row.truncated) omissions.add("truncated");
      if (omissions.size || !content.trim()) partial = true;
      if (!content.trim() && !omissions.size) continue;
      messages.push({
        author: assistant ? "Claude" : "You",
        content: content || "[Message content unavailable]",
        strategy,
        ...metadata(
          row.uuid,
          row.parent_message_uuid,
          assistant ? row.model : undefined,
          row.created_at
        ),
        ...(rich.length ? { rich } : {}),
        ...(attachments.length ? { attachments } : {}),
        ...(omissions.size ? { omissions: Array.from(omissions) } : {})
      });
    }
    const branch = Boolean(
      strategy === "claude-api" && leaf && data.uuid === chatId && !data.has_more
    );
    return {
      strategyId: strategy,
      messages,
      partial,
      historyPartial: Boolean(data.has_more),
      title: typeof data.name === "string" ? data.name : "",
      createdAt: app.timestamp(data.created_at),
      modifiedAt: app.timestamp(data.updated_at),
      branch,
      startVerified: branch,
      ...(branch && !partial ? { expected: messages.length } : {}),
      score: messages.length * 20
    };
  }

  function getDeepSeekSessionId(locationObject) {
    const pathMatch = locationObject.pathname.match(/\/a\/chat\/s\/([^/?#]+)/);
    if (pathMatch) {
      return pathMatch[1];
    }

    const searchParams = new URLSearchParams(locationObject.search);
    return searchParams.get("chat_session_id") || searchParams.get("session_id") || "";
  }

  function getDeepSeekToken(globalObject, getCookieValue) {
    const candidates = ["userToken", "token", "authToken"];

    for (const key of candidates) {
      const raw = globalObject.localStorage.getItem(key);
      if (!raw) {
        continue;
      }

      try {
        const parsed = JSON.parse(raw);
        if (parsed?.value) {
          return parsed.value;
        }
      } catch {
        return raw;
      }
    }

    return getCookieValue("auth_token");
  }

  function makeDeepSeekHeaders(globalObject, token) {
    return {
      accept: "*/*",
      authorization: `Bearer ${token}`,
      "x-app-version": globalObject.localStorage.getItem("dscs_app_version") || "20241129.1",
      "x-client-locale": globalObject.localStorage.getItem("dscs_client_locale") || "en_US",
      "x-client-platform": "web",
      "x-client-version":
        globalObject.localStorage.getItem("dscs_client_version") || "1.3.0-auto-resume",
      "accept-language":
        globalObject.localStorage.getItem("dscs_accept_language") || "en-US,en;q=0.9",
      "cache-control": "no-cache",
      pragma: "no-cache"
    };
  }

  function inferDeepSeekApiAuthor(message) {
    const role =
      `${message?.role || message?.sender || message?.author || message?.type || ""}`.toLowerCase();

    if (["assistant", "bot", "deepseek", "model"].includes(role)) {
      return "DeepSeek";
    }

    if (["user", "human"].includes(role)) {
      return "You";
    }

    if (message?.is_from_bot || message?.is_bot) {
      return "DeepSeek";
    }

    return "You";
  }

  function extractPerplexityPageMessages(documentObject, adapter) {
    const { getCleanText, normalizeWhitespace, queryAll } = app.utils;
    const messages = [];
    const title = normalizeWhitespace(
      (documentObject.title || "").replace(/\s*-\s*Perplexity.*$/i, "")
    );

    const answerCandidates = queryAll(documentObject, [
      "main .prose",
      "main .markdown",
      "main [data-testid='answer']",
      "main [data-testid='thread-answer']"
    ]);

    let bestAnswer = "";
    answerCandidates.forEach((candidate) => {
      if (app.utils.isExcluded(candidate)) return;
      const text = getCleanText(candidate, adapter);
      if (text.length > bestAnswer.length && text !== title) {
        bestAnswer = text;
      }
    });

    if (bestAnswer && title && title.length > 10) {
      messages.push({
        author: "You",
        content: title,
        strategy: "perplexity-page"
      });
    }

    if (bestAnswer) {
      messages.push({
        author: "Perplexity",
        content: bestAnswer,
        strategy: "perplexity-page"
      });
    }

    return messages;
  }

  function metadata(id, parentId, model, date) {
    const result = {};
    for (const [key, value] of Object.entries({ id, parentId, model })) {
      if (
        (typeof value === "string" || Number.isSafeInteger(value)) &&
        /^[\w./:+-]{1,160}$/.test(value)
      ) {
        result[key] = String(value);
      }
    }
    const stamp = app.timestamp(date);
    if (stamp) result.timestamp = stamp;
    return result;
  }

  // Follow explicit parent pointers. Object iteration order is not branch order.
  // Never flatten alternate responses into the current conversation.
  function ancestry(nodes, current, parent) {
    const result = [];
    const seen = new Set();
    while (current && current !== "00000000-0000-4000-8000-000000000000") {
      if (seen.has(current) || !nodes.has(current)) throw Error("Incomplete branch");
      seen.add(current);
      const node = nodes.get(current);
      result.push(node);
      current = parent(node);
      if (current === undefined) throw Error("Missing parent");
    }
    return result.reverse();
  }

  function extractChatGptStateMessages(globalObject, options) {
    const { collectStatePayloads } = app.utils;
    const chatId = globalObject.location.pathname.match(
      /^\/(?:g\/[^/]+\/)?(?:c|share)\/([\w-]{1,160})\/?$/
    )?.[1];
    if (!chatId) return { messages: [] };
    const candidates = [];
    for (const { value, source } of collectStatePayloads(globalObject)) {
      const props = value?.props?.pageProps;
      const conversation =
        props?.conversation || props?.serverResponse?.data || value.conversation || value;
      if (!conversation?.mapping && !Array.isArray(conversation?.messages)) continue;
      const id = conversation.conversation_id || conversation.conversationId || conversation.id;
      if (id && id !== chatId) continue;
      if (!id) {
        if (!["script#__NEXT_DATA__", "window.__NEXT_DATA__"].includes(source)) continue;
        const adapter = app.platforms.findAdapter("chatgpt.com");
        if (globalObject.document.querySelector(adapter.turnSelector)) continue;
      }
      candidates.push(conversation);
    }
    if (candidates.length !== 1) return { messages: [] };
    return reconcileDocuments(
      globalObject,
      parseConversation(candidates[0], chatId, "chatgpt-state", options, true),
      options
    );
  }

  function extractGeminiStateMessages(globalObject) {
    const { collectStatePayloads, flattenStateText, normalizeWhitespace } = app.utils;
    const chatId = globalObject.location.pathname.match(
      /\/(?:app(?:\/c)?|share)\/([\w-]+)\/?$/
    )?.[1];
    const mounted = document.querySelectorAll(
      "user-query, model-response, .query-content, .model-response"
    );
    for (const { value, source } of collectStatePayloads(globalObject)) {
      const conversation = value.conversation || value.props?.pageProps?.conversation;
      if (!Array.isArray(conversation?.turns)) continue;
      const id = conversation.conversationId || conversation.id;
      if (id && id !== chatId) continue;
      if (
        !id &&
        (mounted.length || !["script#__GEMINI_STATE__", "window.__STATE__"].includes(source))
      )
        continue;
      const history = Array.isArray(value.history) ? value.history : [];
      const title =
        conversation.title ||
        history.find((item) => !chatId || item?.conversationId === chatId)?.title;
      const messages = [];
      let partial = Boolean(conversation.hasMore);
      for (const turn of conversation.turns) {
        const add = (author, content, info = {}) => {
          if (!content?.trim()) {
            partial = true;
            return;
          }
          messages.push({ author, content: content.trim(), strategy: "gemini-state", ...info });
        };
        if (typeof turn.query === "string" || typeof turn.response === "string") {
          add("You", turn.query, metadata(turn.queryId, undefined, undefined, turn.queryTimestamp));
          add(
            "Gemini",
            turn.response,
            metadata(turn.responseId, turn.queryId, turn.model, turn.responseTimestamp)
          );
          continue;
        }
        const role = String(turn.author || turn.role || turn.sender).toLowerCase();
        if (!["user", "human", "model", "assistant", "gemini"].includes(role)) {
          partial = true;
          continue;
        }
        add(
          ["user", "human"].includes(role) ? "You" : "Gemini",
          flattenStateText(turn.content || turn.parts || turn.text || turn.message),
          metadata(
            turn.id,
            turn.parentId,
            ["user", "human"].includes(role) ? undefined : turn.model,
            turn.timestamp
          )
        );
      }
      if (messages.length && mounted.length <= messages.length)
        return {
          messages,
          title: typeof title === "string" ? normalizeWhitespace(title) : "",
          createdAt: app.timestamp(conversation.createdAt ?? conversation.created_at),
          modifiedAt: app.timestamp(conversation.updatedAt ?? conversation.updated_at),
          historyPartial: Boolean(conversation.hasMore),
          partial
        };
    }
    return { messages: [] };
  }

  for (const [id, displayName, hostPatterns] of [
    ["qwen", "Qwen Chat", ["chat.qwen.ai", "qwen.ai"]],
    ["kimi", "Kimi", ["kimi.moonshot.cn", "kimi.com"]]
  ]) {
    adapters.push({
      id,
      hostPatterns,
      displayName,
      userLabel: "You",
      assistantLabel: displayName,
      headerCleanupPatterns: [],
      titleSelectors: ["[data-testid='chat-title']", "title"],
      preferredScrollSelectors: ["main"],
      excludedScrollSelectors: ["aside", "nav"],
      strategies: [
        {
          id: "experimental-role",
          messageSelectors: [
            "[data-message-author-role]",
            "[data-role='user']",
            "[data-role='assistant']",
            ".chat-content-item-user",
            ".chat-content-item-assistant",
            ".segment-user",
            ".segment-assistant"
          ],
          contentSelectors: [".markdown", ".prose", ".message-content"]
        }
      ],
      inferAuthor(node) {
        return node.matches(
          "[data-message-author-role='user'], [data-role='user'], .chat-content-item-user, .segment-user"
        )
          ? "You"
          : displayName;
      }
    });
  }

  for (const adapter of adapters) {
    const rules = boundaries[adapter.id];
    if (!rules) continue;
    const users = [...explicit.user, ...rules.user];
    const assistants = [...explicit.assistant, ...rules.assistant];
    const messages = [...users, ...assistants];
    adapter.roles = { user: users.join(","), assistant: assistants.join(",") };
    adapter.turnSelector = [adapter.turnSelector, ...messages].join(",");
    adapter.strategies.push({
      id: adapter.id + "-turns",
      messageSelectors: messages,
      contentSelectors: []
    });
  }

  function findAdapter(hostname, pathname = globalScope.location.pathname) {
    return (
      adapters.find((adapter) =>
        adapter.hostPatterns.some((pattern) => {
          const [host, path] = pattern.split("/");
          return (
            hostname.toLowerCase() === host &&
            (!path || pathname === "/" + path || pathname.startsWith("/" + path + "/"))
          );
        })
      ) || null
    );
  }

  app.platforms = { adapters, findAdapter, turnIds, turnId, reconcileDocuments };
})(window);
