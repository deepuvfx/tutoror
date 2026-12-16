// Adds the Claude learning path (beginner → expert). Runs once per database; safe to run again.
const { db, getSettings, setSetting } = require("./db");

const SUBS = ["Getting Started", "Prompting", "Projects", "Artifacts & Design", "Skills & Connectors", "Productivity", "Claude Code", "API"];

// [title, short title, sub-category, price ₹, original ₹, gradient, summary, description, lessons [title, minutes]]
const COURSES = [
  ["Claude Zero to Expert: The Complete Guide", "Claude Zero to Expert", "Getting Started", 999, 1999, ["#d97757", "#7c3aed"],
    "Everything you need to go from your first chat to using Claude like a professional — in one tutorial.",
    "This is the complete path through Claude. You start with how Claude thinks and how to talk to it, then build up to Projects, files, research, connectors, skills and Claude Code.\n\nEvery lesson is a real task you can repeat the same day: write better, research faster, create documents and slides, and automate the boring parts of your work.\n\nIdeal if you want one tutorial that covers it all. Some features shown need a paid Claude plan.",
    [["How Claude works and which model to choose", 5], ["Writing prompts that get great answers first time", 7], ["Projects: give Claude your files and instructions", 6], ["Files, images and long documents", 5], ["Web search and research reports", 6], ["Creating documents, slides and spreadsheets", 7], ["Connectors: Gmail, Google Drive, Notion and more", 6], ["Skills: teach Claude your way of working", 6], ["Claude Code in 10 minutes", 8], ["Your expert workflow: putting it all together", 5]]],

  ["Prompt Engineering with Claude: Prompts That Work", "Prompt Engineering", "Prompting", 349, 699, ["#b45309", "#f59e0b"],
    "Learn the prompting techniques professionals use to get clear, accurate and on-brand answers from Claude.",
    "Most bad AI answers come from vague prompts. In this tutorial you'll learn a simple structure for any prompt: context, task, examples and format.\n\nYou'll practise giving Claude a role, using examples, structuring long inputs with XML tags, asking it to think step by step, and turning a good prompt into a reusable template.",
    [["Why prompts fail — and the 4-part fix", 5], ["Context and roles: tell Claude who it's helping", 5], ["Examples: show, don't just tell", 5], ["Structuring long inputs with XML tags", 5], ["Step-by-step thinking and checking its own work", 5], ["Building your personal prompt library", 4]]],

  ["Memory, Chat Search & Custom Instructions", "Make Claude Remember You", "Getting Started", 199, 399, ["#0f766e", "#5eead4"],
    "Set up Claude so it remembers your work, your style and your preferences — without repeating yourself.",
    "Stop re-explaining yourself in every chat. This tutorial shows you how to set your profile preferences, use memory and chat search to build on past conversations, and keep sensitive topics out of memory.\n\nYou'll finish with Claude set up to answer in your preferred style, length and language every time.",
    [["Profile preferences: your style, every chat", 4], ["How memory works and what it saves", 4], ["Searching and continuing past chats", 3], ["Privacy: viewing, editing and turning off memory", 3]]],

  ["Research Like a Pro with Claude", "Research Like a Pro", "Productivity", 249, 499, ["#1d4ed8", "#38bdf8"],
    "Use Claude's web search and research to get sourced, up-to-date answers and full reports in minutes.",
    "Learn when Claude answers from its own knowledge and when it searches the web, and how to ask for research you can trust.\n\nYou'll run quick lookups, ask for in-depth research reports with sources, check citations, compare options, and turn findings into a document you can share.",
    [["Knowledge vs web search: when Claude looks things up", 3], ["Asking research questions that get sourced answers", 4], ["Deep research: multi-source reports", 5], ["Checking sources and spotting weak claims", 3], ["Turning research into a shareable report", 3]]],

  ["Create Docs, Slides & Spreadsheets with Claude", "Docs, Slides & Sheets", "Artifacts & Design", 349, 699, ["#7c3aed", "#ec4899"],
    "Ask Claude for a finished document, presentation or spreadsheet — and edit it like a pro.",
    "Claude can now produce real work files, not just chat replies. In this tutorial you'll create a report, a slide deck and a working spreadsheet with formulas, then refine them with follow-up instructions.\n\nYou'll also learn how to export to Word, PowerPoint, Excel and PDF, and how to give Claude your own data and templates so the results look like yours.",
    [["From a chat to a finished file", 4], ["Writing a polished report or proposal", 5], ["Building a slide deck from your notes", 5], ["Spreadsheets with formulas, charts and analysis", 6], ["Editing, exporting and sharing your work", 4]]],

  ["Claude Design: Prototypes, Posters & One-Pagers", "Claude Design", "Artifacts & Design", 299, 599, ["#be185d", "#fb7185"],
    "Design app screens, landing pages, posters and one-pagers by talking to Claude — no design software needed.",
    "Claude Design lets you create visual work in conversation and edit it directly on the canvas.\n\nYou'll design a landing page, a social media poster and an app prototype, apply your own brand colours and fonts with a design system, and export the result.",
    [["What Claude Design can make", 3], ["Your first design from a single prompt", 5], ["Editing on the canvas and asking for variations", 5], ["Using your brand: colours, fonts and design systems", 4], ["Prototypes and exporting your work", 4]]],

  ["Connect Claude to Gmail, Drive, Notion & More", "Connectors Masterclass", "Skills & Connectors", 299, 599, ["#059669", "#a3e635"],
    "Use connectors so Claude can read your email, calendar and documents and get real work done in your apps.",
    "Connectors (built on the Model Context Protocol, MCP) let Claude work with the tools you already use.\n\nYou'll connect Gmail, Google Calendar and Google Drive, ask Claude to summarise your inbox and prepare for meetings, find files across your documents, and learn the permission settings that keep you in control.",
    [["What connectors are and how MCP works", 4], ["Connecting Gmail, Calendar and Google Drive", 5], ["Inbox summaries and meeting prep", 5], ["Finding and using information across your files", 4], ["Permissions and staying in control", 4]]],

  ["Build Your Own Claude Skill", "Build a Claude Skill", "Skills & Connectors", 349, 699, ["#4338ca", "#a78bfa"],
    "Teach Claude to do a task exactly your way, every time, by writing a reusable skill.",
    "A skill is a folder of instructions — at minimum a single SKILL.md file — that Claude loads when the task needs it.\n\nYou'll learn how skills differ from connectors and plugins, write a skill for a real task (like your brand's caption style or a weekly report), test it, improve it and share it with your team.",
    [["Skills vs connectors vs plugins", 4], ["Anatomy of a SKILL.md file", 4], ["Writing your first skill step by step", 6], ["Testing and improving your skill", 4], ["Sharing skills and bundling them in a plugin", 4]]],

  ["Claude Code Masterclass: CLAUDE.md, Subagents & Hooks", "Claude Code Masterclass", "Claude Code", 499, 999, ["#ea580c", "#facc15"],
    "Go beyond the basics: configure Claude Code like an expert with CLAUDE.md, skills, subagents, hooks and plugins.",
    "For people who already have Claude Code running and want to work faster and more reliably.\n\nYou'll write a strong CLAUDE.md for your project, add skills and slash commands, delegate work to subagents, automate checks with hooks, connect MCP servers and package your setup as a plugin your team can install.",
    [["Setting up a project the expert way", 5], ["Writing a CLAUDE.md that Claude follows", 6], ["Skills and custom slash commands", 6], ["Subagents: splitting big jobs", 6], ["Hooks: automatic checks and formatting", 6], ["MCP servers and plugins for your team", 6]]],

  ["Build an MCP Server for Claude", "Build an MCP Server", "Skills & Connectors", 449, 899, ["#0e7490", "#22d3ee"],
    "Connect Claude to your own app, database or API by building a Model Context Protocol server.",
    "MCP is the open standard Claude uses to talk to external tools. In this tutorial you'll build a small MCP server with tools Claude can call, test it locally, and connect it to Claude and Claude Code.\n\nBasic JavaScript or Python knowledge helps.",
    [["MCP in plain English: tools, resources and prompts", 5], ["Setting up your first server", 6], ["Adding tools Claude can call", 7], ["Testing with Claude Code", 6], ["Security, permissions and going live", 6]]],

  ["Claude API for Beginners: Build Your First AI App", "Your First Claude App", "API", 449, 899, ["#334155", "#d97757"],
    "Call Claude from your own code and build a simple AI-powered app, step by step.",
    "Learn the Claude API from scratch: get an API key in the Claude Console, send your first message, write system prompts, stream responses and give Claude tools to use.\n\nYou'll finish with a small working app and a clear understanding of pricing, models and rate limits.",
    [["Console, API keys and choosing a model", 4], ["Your first API call", 5], ["System prompts and conversations", 5], ["Streaming responses into your app", 5], ["Tool use: letting Claude call your functions", 6], ["Costs, limits and best practices", 3]]],

  ["Automate Your Work with Claude", "Automate with Claude", "Productivity", 299, 599, ["#9333ea", "#2dd4bf"],
    "Hand Claude bigger jobs: scheduled tasks, work in your apps and files, and reports that run while you're away.",
    "Learn how to give Claude multi-step tasks instead of single questions.\n\nYou'll set up a recurring scheduled task (like a Monday morning briefing), let Claude work with files on your computer, and use it to prepare reports and spreadsheets end to end — while keeping approvals for anything important.",
    [["From questions to tasks: thinking in outcomes", 4], ["Scheduled tasks: work that runs on its own", 5], ["Working with your files and folders", 5], ["Approvals and safety for bigger tasks", 3], ["Three ready-to-use automations", 3]]],

  ["Claude for Content Creators: Scripts, Captions & Calendars", "Claude for Creators", "Productivity", 199, 399, ["#db2777", "#f97316"],
    "Plan, script and caption a month of Reels and posts with Claude — in English, Malayalam, Hindi and more.",
    "Built for Instagram and YouTube creators. You'll use Claude to find content ideas, write hooks and short-form scripts, create captions and hashtags in your own voice and language, and build a 30-day content calendar.\n\nYou'll also set up a Project so Claude always remembers your brand.",
    [["A Project that knows your brand and audience", 3], ["Content ideas and hooks that stop the scroll", 4], ["Writing Reel and Shorts scripts", 4], ["Captions and hashtags in any language", 3], ["Your 30-day content calendar", 2]]],
];

module.exports = function seedClaude() {
  if (getSettings().seed_claude_v1) return;
  const claude = db.prepare("SELECT * FROM categories WHERE slug='claude' AND parent_id IS NULL").get();
  if (!claude) return;
  const slug = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const tx = db.transaction(() => {
    const subId = {};
    SUBS.forEach((name, i) => {
      let s = db.prepare("SELECT id FROM categories WHERE parent_id=? AND name=?").get(claude.id, name);
      if (!s) s = { id: db.prepare("INSERT INTO categories(parent_id,name,slug,color,position) VALUES(?,?,?,?,?)").run(claude.id, name, "claude-" + slug(name), claude.color, i).lastInsertRowid };
      else db.prepare("UPDATE categories SET position=? WHERE id=?").run(i, s.id);
      subId[name] = s.id;
    });
    db.prepare("UPDATE courses SET featured=0").run();
    COURSES.forEach(([title, short, sub, price, old, [g1, g2], summary, description, lessons], i) => {
      const cs = slug(title);
      if (db.prepare("SELECT 1 FROM courses WHERE slug=?").get(cs)) return;
      const minutes = lessons.reduce((a, l) => a + l[1], 0);
      const id = db.prepare(`INSERT INTO courses(slug,title,short_title,summary,description,category_id,subcategory_id,price_paise,compare_price_paise,duration_min,grad1,grad2,published,featured,position)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`).run(cs, title, short, summary, description, claude.id, subId[sub], price * 100, old * 100, minutes, g1, g2, i === 0 ? 1 : 0, i * 2).lastInsertRowid;
      lessons.forEach(([lt, lm], k) => db.prepare("INSERT INTO lessons(course_id,position,title,duration_min,is_preview) VALUES(?,?,?,?,?)").run(id, k, lt, lm, 0));
    });
    // Lesson outlines for the two original Claude tutorials, if they have none yet.
    const outlines = {
      "build-a-personal-assistant-with-claude-projects": [["Creating your first Project", 3], ["Adding your documents and knowledge", 4], ["Writing project instructions that stick", 4], ["Daily tasks: writing, planning and research", 4], ["Sharing and keeping your Project up to date", 3]],
      "claude-code-ship-a-website-without-coding": [["Installing Claude Code and starting a project", 5], ["Describing the website you want", 5], ["Reviewing and changing what Claude builds", 7], ["Adding pages, images and a contact form", 5], ["Publishing your site online", 5]],
    };
    for (const [cs, ls] of Object.entries(outlines)) {
      const c = db.prepare("SELECT id FROM courses WHERE slug=?").get(cs);
      if (!c || db.prepare("SELECT 1 FROM lessons WHERE course_id=?").get(c.id)) continue;
      ls.forEach(([lt, lm], k) => db.prepare("INSERT INTO lessons(course_id,position,title,duration_min) VALUES(?,?,?,?)").run(c.id, k, lt, lm));
    }
    setSetting("seed_claude_v1", "1");
  });
  tx();
};
