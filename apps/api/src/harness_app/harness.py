from __future__ import annotations

import ast
import math
from collections.abc import AsyncIterator
from typing import Any

from langchain.agents import create_agent
from langchain.tools import tool
from langchain_core.messages import AIMessage, AIMessageChunk
from langchain_openai import ChatOpenAI

from harness_app.config import Settings
from harness_app.prompting import SYSTEM_PROMPT
from harness_app.telemetry import LangSmithTelemetry


class HarnessConfigurationError(RuntimeError):
    pass


type Number = int | float

_MAX_EXPRESSION_LENGTH = 200
_MAX_EXPONENT = 100
_MAX_ABSOLUTE_RESULT = 10**100


def _validated_result(result: Number) -> Number:
    if not math.isfinite(result) or abs(result) > _MAX_ABSOLUTE_RESULT:
        raise ValueError("The result is too large.")
    return result


def _evaluate_arithmetic(node: ast.expr) -> Number:
    if isinstance(node, ast.Constant):
        value = node.value
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise ValueError("Only numbers and arithmetic operators are supported.")
        return _validated_result(value)

    if isinstance(node, ast.UnaryOp):
        operand = _evaluate_arithmetic(node.operand)
        if isinstance(node.op, ast.UAdd):
            return _validated_result(+operand)
        if isinstance(node.op, ast.USub):
            return _validated_result(-operand)
        raise ValueError("That unary operator is not supported.")

    if not isinstance(node, ast.BinOp):
        raise ValueError("Only numbers and arithmetic operators are supported.")

    left = _evaluate_arithmetic(node.left)
    right = _evaluate_arithmetic(node.right)
    if isinstance(node.op, ast.Add):
        result = left + right
    elif isinstance(node.op, ast.Sub):
        result = left - right
    elif isinstance(node.op, ast.Mult):
        result = left * right
    elif isinstance(node.op, ast.Div):
        result = left / right
    elif isinstance(node.op, ast.FloorDiv):
        result = left // right
    elif isinstance(node.op, ast.Mod):
        result = left % right
    elif isinstance(node.op, ast.Pow):
        if abs(right) > _MAX_EXPONENT:
            raise ValueError("The exponent is too large.")
        powered = left**right
        if isinstance(powered, complex):
            raise ValueError("Complex results are not supported.")
        result = powered
    else:
        raise ValueError("That arithmetic operator is not supported.")
    return _validated_result(result)


class AgentHarness:
    """The intentionally small LangChain harness that users extend with domain tools."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._agent: Any | None = None
        self.telemetry = LangSmithTelemetry(settings)

    def _get_agent(self) -> Any:
        if self.settings.openai_api_key is None:
            raise HarnessConfigurationError(
                "OpenAI is not configured. Add OPENAI_API_KEY to your .env file."
            )
        if self._agent is None:
            model_name = self.settings.openai_model.removeprefix("openai:")
            model = ChatOpenAI(
                model=model_name,
                api_key=self.settings.openai_api_key,
                use_responses_api=True,
            )
            self._agent = create_agent(
                model=model,
                tools=[calc],
                system_prompt=SYSTEM_PROMPT,
                name="starter_assistant",
            )
        return self._agent

    async def stream(
        self,
        messages: list[dict[str, str]],
        *,
        conversation_id: str,
        user_id: str,
    ) -> AsyncIterator[str]:
        agent = self._get_agent()
        try:
            telemetry_context = self.telemetry.context()
        except ValueError as exc:
            raise HarnessConfigurationError(str(exc)) from exc

        config = self.telemetry.run_config(
            conversation_id=conversation_id,
            user_id=user_id,
        )
        with telemetry_context:
            stream = agent.astream(
                {"messages": messages},
                config=config,
                stream_mode="messages",
                version="v2",
            )
            async for event in stream:
                token: Any | None = None
                if isinstance(event, dict) and event.get("type") == "messages":
                    data = event.get("data")
                    if isinstance(data, tuple | list) and data:
                        token = data[0]
                elif isinstance(event, tuple | list) and event:
                    token = event[0]
                if token is None:
                    continue
                text = self._text_from_token(token)
                if text:
                    yield text

    def close(self) -> None:
        self.telemetry.close()

    @staticmethod
    def _text_from_token(token: Any) -> str:
        if not isinstance(token, AIMessage | AIMessageChunk):
            return ""
        content = getattr(token, "content", "")
        if isinstance(content, str):
            return content
        if not isinstance(content, list):
            return ""
        parts: list[str] = []
        for block in content:
            if not isinstance(block, dict):
                continue
            if block.get("type") in {"text", "output_text"} and isinstance(block.get("text"), str):
                parts.append(block["text"])
        return "".join(parts)


@tool(
    "calculator",
    description="Performs basic arithmetic calculations from a numeric expression.",
)
def calc(expression: str) -> str:
    """Evaluate an expression using numbers, parentheses, and basic arithmetic operators."""
    if len(expression) > _MAX_EXPRESSION_LENGTH:
        return "Calculation error: the expression is too long."
    try:
        parsed = ast.parse(expression, mode="eval")
        return str(_evaluate_arithmetic(parsed.body))
    except (ArithmeticError, SyntaxError, ValueError) as exc:
        return f"Calculation error: {exc}"
