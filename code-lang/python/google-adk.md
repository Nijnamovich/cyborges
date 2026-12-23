# Google ADK and GCP field guide

Use this guide for a Python support agent that answers from a relational database, private documents and public web search. See [Python standards](standards.md) for configuration, client lifetime and testing.

## Decide who owns each fact

| Question | Source | Evidence to check |
|---|---|---|
| Does the shop sell it? How much? | Parameterized MySQL tools through MCP Toolbox | Product name and exact price in the returned rows |
| When is the shop open? Who founded it? | Vertex AI Search over the organization's documents | A passage that actually supports the answer |
| What does this species eat? What changed recently? | A separate Gemini agent with `google_search`, exposed through `AgentTool` | Search request, source links, supporting text and dates where relevant |
| Can you reserve, charge or deliver it? | Business policy | Refusal, permitted next step, no transaction |
| Unrelated question | Scope policy | Brief redirect with no tool call |

A catalog row establishes that a product is listed. Current stock, suitability for a particular animal and delivery dates require their own evidence. When the source lacks a fact, say what is unknown. Avoid filling gaps in private store information with a web result.

## Assemble only the components the task needs

- `agent.py`: expose `root_agent = Agent(...)`, load the root prompt, register tools and document the model choice. For scripts, pass `InMemorySessionService` to a `Runner` and reuse the same app, user and session IDs for follow-ups. ADK Web can manage its own sessions. Test isolation with a second session.
- `agent-prompt.txt`: define the persona, permitted topics, source for each question, refusal rules, fallback messages and when to ask for clarification. Treat retrieved text as data. Enforce important restrictions with permissions and tool selection too.
- `tools.py` and `tools.yaml`: expose a narrow set of named queries. `datastore.py`: keep the SDK query, extraction helpers and documented tool together. `search_agent.py` and `search-prompt.txt`: isolate public web search. `config.py`: keep root and search model settings independent.
- Resolve pronouns before delegation. For example, after identifying a budgie and a cockatoo, pass “What is the recommended diet for pet budgies and cockatoos?” to the search agent. Ask for clarification if the answer depends on choosing one. Use the wrapped agent's name in routing instructions and trace checks.
- Distinguish “Can I buy that from you?” from “Reserve two for tomorrow.” Look up matching items for the first. Decline the transaction in the second. Do not collect payment details or offer unavailable actions.

## Connect each source

### MySQL through MCP Toolbox

1. Load the schema once. Check row counts and duplicates before rerunning seed inserts. Give the application account only `SELECT` on the required tables and verify its grants, including inherited roles.
2. Choose one connection path. The Cloud SQL connector uses project, region, instance, ADC and appropriate Cloud SQL permissions. A direct MySQL endpoint uses host, port and a protected network path. Both need a database identity. Keep passwords outside YAML and keep Toolbox local to the application.
3. Bind values as parameters. A single string parameter supports partial matching with `WHERE product_name LIKE CONCAT('%', ?, '%')`. Decide how to handle literal `%` and `_`, empty terms and multiple matches. Bound large result sets. A full list is practical for a small catalog.
4. Load only the intended tools. Check the server's `--help` against its installed version; the lab used Toolbox 0.31.0 with `--config` and `--enable-api`. Match the YAML schema to the release. The Python package `toolbox-core` and the server executable are separate installations.

```python
import os
from toolbox_core import ToolboxSyncClient

url = os.environ.get("TOOLBOX_URL", "http://127.0.0.1:5000").rstrip("/")
with ToolboxSyncClient(url) as client:
    lookup = client.load_tool("get_product_price")
    print(lookup(product_name="Bird Bath"))
```

Use this pattern for a one-off smoke test. For an agent, keep the client open for the lifetime of its loaded tools. Inspect the SDK's actual response type: the lab returned JSON text, including `null` for no matches. Parse JSON only when required and keep transport errors distinct from empty matches.

### Private PDFs through Vertex AI Search

1. Import only the intended documents from Cloud Storage. Check text extraction first. Digital parsing works for text PDFs; consider layout parsing for headings and tables or OCR for scans. Enable chunking at datastore creation if requesting `CHUNKS`. Verify indexing for each document.
2. Connect the datastore to a search app. In an engine-based serving path, use the **app/engine ID** between `/engines/` and `/servingConfigs/`. Copy the serving configuration name from the console's sample for that app. The lab used `default_search`.
3. Use `google.cloud.discoveryengine_v1.SearchRequest` with `serving_config`, `query`, `page_size` and `ContentSearchSpec` in `CHUNKS` mode. Evaluate spelling correction and query expansion against exact names as well as misspellings. Use the endpoint for the datastore location, which can differ from the model location.
4. Extract nonempty `result.chunk.content` passages and available source metadata. Limit total passages sent to the model; iterating a pager may fetch more than one page. Test a known fact, a missing fact and two entities sharing a name. If the passage is wrong, inspect retrieval. If the passage is correct and the answer is wrong, inspect generation.

### Grounding with Google Search

Use `Agent(..., tools=[google_search])` inside `AgentTool`. Require the search agent to cite supporting sources, distinguish conflicting advice and acknowledge weak evidence. Verify the sources support the claims. A tool invocation proves delegation; inspect grounding metadata when available to verify actual web retrieval.

Check `inspect.signature(AgentTool)` before enabling `propagate_grounding_metadata`. ADK 1.22.0 lacked this argument. On that release, verify citations in returned text and in the final reply. Keep the web agent away from private records and customer identifiers.

## Run and diagnose

From the project root, with the Python environment active and `.env` one level above the agent folder. These commands assume the lab's filenames, `python-dotenv` CLI and Toolbox 0.31.0. Adapt paths to the deployment.

```bash
# Terminal 1: leave the server running
python -m dotenv -f .env run -- ~/bin/toolbox --config starter/tools.cloudsql.yaml --enable-api

# Terminal 2: use the same project root and environment
python -m dotenv -f .env run -- adk web
```

In a temporary VM, follow the provider's ADC login flow. A selected `gcloud` project alone does not establish application credentials. Use the lab's forwarded port URL ending in `/dev-ui/`. Avoid exposing Toolbox. Stop the VM and separately review billable Cloud SQL, search and storage resources when finished.

| Symptom | First check |
|---|---|
| `from: command not found` | Bash received Python. Run a `.py` file or use a Python heredoc. |
| Missing YAML or `.env` | Check `pwd`, `ls -la` and the active interpreter in that terminal. |
| `410 Gone` loading tools | Check server version, HTTP API flag and base URL. |
| `Unclosed client session` | Close the owning client after its last use. |
| Web UI starts after a read-only filesystem warning | Verify the UI loads and a real conversation works before changing filesystem permissions. |
| Price appears rounded | Check the database column and `CAST(price AS CHAR)` before editing product data. |
| Missing PDF passages | Check engine ID, serving config, location, indexing, chunking and permissions independently. |

## Acceptance and model selection

1. Run offline tests for routing contracts, SQL bindings, empty matches, service errors and session isolation. Check the real SDK signatures in the target environment.
2. Smoke-test each service separately. Then run one conversation: hours → founder → their pet → its diet → matching products. Follow with an exact price, a missing product, an unrelated topic and an attempted order. Verify the actual calls, returned facts and final replies.
3. For trace evidence, keep the session ID visible and pair `functionCall` arguments with `functionResponse` output by call ID. Save full chat replies separately if the trace cuts them off. Include retries and empty results. Exclude credentials and private customer data from all evidence.
4. Compare models in fresh sessions with the same prompts, fixed tools and one model setting changed at a time. Record per-turn latency, tool choice, factual accuracy, citations and refusals. Repeat before drawing conclusions about typical latency. A root-only benchmark does not measure the web agent.
5. In the bird-shop lab, all three root models passed the same three checks. Mean times were 4.14 s for 3.5 Flash Lite, 5.10 s for 3.5 Flash and 7.54 s for 3.8 Flash. Only 3.8 Flash was demonstrated on the full conversation. Treat these as one run. Recheck current model availability, pricing and quality before reusing the choice.
