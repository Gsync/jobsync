---
type: how-to
title: Questions
description: Adding code to a question's answer with the code block button, and taking an AI technical quiz on a job and saving the questions you miss.
feature: questions
tags: [questions, answers, code, code block, syntax highlighting, language, auto-detect, technical quiz, interview practice]
aliases: [question bank, interview questions, code snippet, quiz me, practise technical questions]
status: stable
stale_after: 2027-11-25
---

# Questions

## How do I add code to an answer?

Click the code block button (the `<>` icon in a square, last in the answer toolbar) to turn the current line into a code block. You can also type ```` ``` ```` followed by a space at the start of a line, or paste code copied from VS Code. Click the button first, then type or paste: selecting several existing lines turns each one into its own block.

While the caret is inside a code block, a **Language** picker appears next to the toolbar buttons. Pick the language to colour the code for it, or leave **Auto-detect** and JobSync guesses the language from the code itself. A block saved from AI chat with a language label such as `ts` keeps that label and shows the picker's placeholder until you choose a language.

Inside the block, Enter adds a new line. Press Enter three times at the end of the block, or the down arrow at the end of the block, to leave it and continue writing normal text.

Code shows in colour on the Questions page and in AI chat replies, in both light and dark mode.

## How do I take a technical quiz for a job?

Open the job's page, open **Chat AI** and click **Technical quiz** (shown while the chat is empty), or ask the assistant to quiz you. You get up to 10 multiple-choice questions based on that job's description. After adding a job in the chat, you can also click **Technical quiz** on its card.

The job needs a full description, because the questions come from it. If the description is missing or very short, the chat says so and no quiz starts. You also need an AI provider and model.

Pick an answer and click **Submit** to see whether it is right, with an explanation. You can start answering while later questions are still being written. **End quiz** finishes early and scores the questions you answered. At the end you can review every answer, choose **Retake quiz** or **Retry missed**, or click **5 more questions** for new ones.

The results list the questions you missed, all ticked. Untick any you don't want, then click **Add 3 to question bank**, where the number follows your ticks. Each one is saved to **Questions** with its code, the right answer, the explanation and skill tags. A question already in your bank isn't added twice: the chat asks what to do with it.

Your quiz stays in the conversation after a reload, but clearing the chat removes it. **AI Match** and **Cover Letter** on a job page, and **Review** on a resume, also clear the chat. They ask first if your quiz is unfinished or has missed questions you haven't added.

Questions and answers are written by AI and can be wrong, more often with small local models. Check anything that looks off before you rely on it.
