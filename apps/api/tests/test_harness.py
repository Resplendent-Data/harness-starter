from harness_app.harness import AgentHarness, calc
from langchain_core.messages import AIMessageChunk, ToolMessage


def test_text_from_token_returns_assistant_text() -> None:
    token = AIMessageChunk(content="The answer is 14.")

    assert AgentHarness._text_from_token(token) == "The answer is 14."


def test_text_from_token_ignores_tool_results() -> None:
    token = ToolMessage(content="14", tool_call_id="calculator-call")

    assert AgentHarness._text_from_token(token) == ""


def test_calculator_evaluates_basic_arithmetic() -> None:
    assert calc.invoke({"expression": "2 + 3 * 4"}) == "14"


def test_calculator_rejects_python_execution() -> None:
    result = calc.invoke({"expression": "__import__('os').getcwd()"})

    assert result == "Calculation error: Only numbers and arithmetic operators are supported."
