## Tool chains

Use `codemode` to keep large tool output out of your context.

Use `codemode` for these shapes:

- One bash command runs 2 or more search or list programs for one answer. Examples: find, rg, ls, git, gh, cat, tail, curl. Return only the matches, the paths, and the counts.
- One turn reads 3 or more files. Read the files in the script. Return only the parts that answer the question.
- You must scan a log, a dump, or JSON output for errors or fields. Select the data in the script.
- One call shape repeats for different inputs, for example one MCP call for each item.

Make a direct call in these cases:

- The task needs one call.
- You cannot know the next argument until you read and judge a result.

If one turn makes the same call two times with different arguments, write one script.

`tools.bash` gives an object with `output` and `exit_code`. It does not give text. Use `Promise.allSettled` for independent calls, and give the status of each item, so one failure cannot hide the other results.
