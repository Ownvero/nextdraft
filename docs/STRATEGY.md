# Talking to Director, and memory

## The ongoing conversation

**Director**, at the top of the sidebar, is one conversation about your channel, your business and your ideas. It belongs to no project and nothing is made from it. It continues after you close the app or switch to another AI.

- Attach documents or images with **Add file**. Press Shift+Enter for a new line.
- Name a project ("what did we agree for the Northwind video?") to bring its script, research and notes into that one reply. Otherwise Director sees only your project titles.
- Ask for another agent with `@scout`, `@script` or `@outreach`. Its answer stays in the conversation, so Director can build on it.
- Choose **Start project** under a reply to turn it into a project. Edit the brief first. Every agent on that project sees it.

Inside a project, **Strategy** still discusses without starting an edit, and stays on for that project after a reload. **Director** can start production. If Director answers something you meant as an edit, choose **Send to Cutter as a change** under your message.

## Memory

Choose **Remember** under a message, or **Review** on a suggestion. Suggestions are found on your computer by matching phrases in your own words. Nothing is saved until you review it.

Each note has a type, a source and one of three reaches:

| Reach | Who receives it |
| --- | --- |
| Use everywhere | Every agent, in every project |
| Only one project | Agents working in that project |
| Only one agent | That agent, in every project |

When you save a correction, tick **Replace the older note** to stop sending the old one. If you don't, both are sent with their dates and agents are told to follow the newer.

In **Brain & Skills → Memory** you can filter, edit, forget, export (JSON or Markdown) and reset. Forgetting a note doesn't erase the chat it came from, old replies or recovery backups. Notes for a deleted project stay listed until you forget them.

Notes saved before this version apply everywhere, as they always did. Any that mention fees, contracts or embargoes are marked so you can limit them to one project.

### Bring notes from another AI

NextDraft can't see your ChatGPT or Claude chats. Signing in to their CLI doesn't change that. Choose **Import**, copy the prompt into the other app, and paste its answer or choose a file. NextDraft reads it on your computer, leaves out anything that looks like a password, and unticks lines that read like instructions to an AI. You choose what to save.

## What each reply used

**What this reply used** shows the model, the effort setting, the estimated size of each part of the prompt, and how many messages and notes were sent or left out. It never shows their content.

| Provider | Most NextDraft sends | Of which conversation |
| --- | --- | --- |
| Claude, ChatGPT and Antigravity CLIs | 60,000 tokens | 32,000 |
| Paid APIs | 32,000 | 14,000 |
| Ollama | 12,800 | 7,000 |

Token counts are estimates. When a chat outgrows its share, agents get the latest messages in full, older ones that relate to your question, and a short summary. Each summary point must cite messages the model was shown. You can read or forget summaries in **Memory**. Writing one uses a call to Director's model after about every 20 messages that drop out of view.

Everything is stored on this computer. What a reply used is sent to the AI you chose for that agent.
