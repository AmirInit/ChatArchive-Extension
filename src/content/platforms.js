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
      async extractFromState(globalObject) {
        const result = extractChatGptStateMessages(globalObject);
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

  async function providerRequest(globalObject, url, signal, headers) {
    if (new URL(url).origin !== globalObject.location.origin) throw Error("Wrong provider origin");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 12_000);
    try {
      const response = await globalObject.fetch(url, {
        method: "GET",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        headers
      });
      if (!response.ok || Number(response.headers?.get("content-length")) > 64 * 1024 * 1024)
        throw Error("Provider unavailable");
      return await response.json();
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  }

  function normalizeClaude(data, chatId, strategy) {
    if (data.uuid && data.uuid !== chatId) throw Error("Mismatched conversation");
    let rows = data.chat_messages || [];
    const leaf = data.current_leaf_message_uuid;
    if (leaf) {
      const nodes = new Map(rows.map((row) => [row.uuid, row]));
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
      let content = formatClaudeApiContent(row.content);
      if (!content && !row.content?.length && typeof row.text === "string") content = row.text;
      for (const file of [...(row.files || []), ...(row.attachments || [])]) {
        if (typeof file.file_name === "string") content += "\n\n[File: " + file.file_name + "]";
        partial = true;
      }
      if (row.stop_reason === "max_tokens" || row.truncated || !content.trim()) partial = true;
      if (!content.trim()) continue;
      messages.push({
        author: row.sender === "assistant" ? "Claude" : "You",
        content: content.trim(),
        strategy,
        ...metadata(row.uuid, row.parent_message_uuid, row.model, row.created_at)
      });
    }
    return {
      strategyId: strategy,
      messages,
      partial,
      title: typeof data.name === "string" ? data.name : "",
      branch: Boolean(strategy === "claude-api" && leaf && data.uuid === chatId),
      score: messages.length * 20
    };
  }

  function formatClaudeApiContent(items) {
    if (!Array.isArray(items)) return "";
    return items
      .map((item) => {
        if (!item || item.is_hidden) return "";
        if (item.type === "text") return typeof item.text === "string" ? item.text : "";
        if (item.type === "thinking") {
          // Only the visible summary, never a provider's private thinking field.
          return typeof item.summary === "string" ? item.summary : "";
        }
        if (item.type === "tool_use" && typeof item.input?.content === "string") {
          return app.utils.fence(item.input.content, item.input.language);
        }
        if (item.type === "tool_result") {
          return Array.isArray(item.content)
            ? formatClaudeApiContent(item.content)
            : typeof item.content === "string"
              ? item.content
              : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n\n");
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
    const millis =
      typeof date === "number"
        ? date * 1000
        : typeof date === "string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(date)
          ? Date.parse(date)
          : NaN;
    if (Number.isFinite(millis) && Math.abs(millis) <= 8.64e15)
      result.timestamp = new Date(millis).toISOString();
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

  function extractChatGptStateMessages(globalObject) {
    const { collectStatePayloads, flattenStateText, normalizeWhitespace } = app.utils;
    const chatId = globalObject.location.pathname.match(/\/(?:c|share)\/([\w-]+)\/?$/)?.[1];
    if (!chatId) return { messages: [] };
    const candidates = [];
    for (const { value, source } of collectStatePayloads(globalObject)) {
      const props = value?.props?.pageProps;
      const conversation =
        props?.conversation ||
        props?.serverResponse?.data ||
        value.conversation ||
        (value.mapping && value.current_node && value.conversation_id === chatId ? value : null);
      if (!conversation?.mapping) continue;
      const id = conversation.conversation_id || conversation.conversationId || conversation.id;
      if (id && id !== chatId) continue;
      if (
        [conversation.conversation_id, conversation.conversationId].some(
          (value) => value && value !== chatId
        )
      )
        continue;
      if (!id && source !== "script#__NEXT_DATA__" && source !== "window.__NEXT_DATA__") continue;
      if (!id && document.querySelector("[data-message-author-role]")) continue;
      candidates.push(conversation);
    }
    if (candidates.length !== 1) return { messages: [] };
    const [chat] = candidates;
    const nodes = new Map(Object.entries(chat.mapping));
    const leaf = chat.current_node || chat.currentNode;
    if (!leaf && [...nodes.values()].some((n) => n?.children?.length > 1 || n?.parent))
      return { messages: [] };
    const rows = leaf ? ancestry(nodes, leaf, (node) => node.parent) : Array.from(nodes.values());
    const messages = [];
    let partial = Boolean(chat.has_more);
    for (const { message, parent } of rows) {
      if (!message || message.metadata?.is_visually_hidden_from_conversation) continue;
      const role = message.author?.role || message.role;
      if (!["user", "assistant", "tool"].includes(role)) continue;
      if (message.recipient && message.recipient !== "all") continue;
      if (
        [
          "thoughts",
          "reasoning_recap",
          "reasoning",
          "user_editable_context",
          "model_editable_context"
        ].includes(message.content?.content_type)
      )
        continue;
      const content = flattenStateText(message.content || message.parts).trim();
      if (
        !content ||
        (message.status && message.status !== "finished_successfully") ||
        message.metadata?.finish_details?.type === "length"
      )
        partial = true;
      if (!content) continue;
      if (message.content?.parts?.some?.((part) => typeof part !== "string" && !part?.text))
        partial = true;
      messages.push({
        author: role === "user" ? "You" : role === "assistant" ? "ChatGPT" : "tool",
        content,
        strategy: "chatgpt-state",
        ...metadata(message.id, parent, message.metadata?.model_slug, message.create_time)
      });
    }
    const mounted = app.utils
      .queryAll(document, "[data-message-author-role]")
      .filter((node) => !app.utils.isExcluded(node));
    const ids = new Set(messages.map((m) => m.id));
    if (
      mounted.length > messages.length ||
      Array.from(mounted).some((node) => node.dataset.messageId && !ids.has(node.dataset.messageId))
    ) {
      return { messages: [] };
    }
    return {
      messages,
      title: typeof chat.title === "string" ? normalizeWhitespace(chat.title) : "",
      branch: Boolean(
        leaf &&
        (chat.id === chatId || chat.conversation_id === chatId || chat.conversationId === chatId)
      ),
      partial
    };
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
          add("You", turn.query);
          add("Gemini", turn.response);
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
          metadata(turn.id, turn.parentId, turn.model, turn.timestamp)
        );
      }
      if (messages.length && mounted.length <= messages.length)
        return {
          messages,
          title: typeof title === "string" ? normalizeWhitespace(title) : "",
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

  app.platforms = { adapters, findAdapter };
})(window);
