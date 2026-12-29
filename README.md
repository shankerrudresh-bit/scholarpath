# ScholarPath

An open agentic website that helps students find scholarships and understand why they do or do not match.

**Live site:** https://shankerrudresh-bit.github.io/scholarpath/

## The problem

Scholarship rules are spread across many websites and can be hard to understand. Students may miss a deadline or not know which rule blocks them.

## Features

- A step-by-step form that works without any AI key
- A chat assistant that fills the form from plain English and checks eligibility
- Result cards with clear statuses, such as may be eligible, needs checking, closed or not a match
- Document checklists and official links
- Eligibility decided by code, not guessed by the AI model
- Optional chat history, saved only in your browser

## Try it

1. Open the live site.
2. Use the form, or add your own AI provider key in **AI settings** to use the chat.
3. Ask: "I'm a girl in 1st year BE in India. I scored 82% in my last exam. My category is General. My dad earns 25000 a month. Which scholarships can I check?"

## Built with

HTML, CSS and JavaScript, on the runtime and `agentify-website` skill from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web). Coding help came from AI assistants, including GitHub Copilot.

Agent discovery file: [`.well-known/nsdeploy.json`](https://shankerrudresh-bit.github.io/scholarpath/.well-known/nsdeploy.json)

## Privacy

Chat messages and the page data the assistant uses are sent to the AI provider you choose. Chat history is off by default. Do not save it on a shared computer.

## Limitations

- ScholarPath is a guide, not an award decision. It does not submit applications.
- It covers only a small list of scholarships.
- Some rules could not be verified and are marked for checking.
- Dates and rules change. Always confirm them on the official page.