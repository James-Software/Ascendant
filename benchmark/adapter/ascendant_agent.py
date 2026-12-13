"""Harbor 0.27 host adapter. Only the bundled actor and site client enter main."""

import json
import os
from pathlib import Path
from typing import Literal

from harbor.agents.base import BaseAgent
from harbor.agents.capabilities import AgentCapabilities
from harbor.agents.options import AgentOptions
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext
from harbor.models.trajectories import Trajectory

HERE = Path(__file__).resolve().parent
RUNTIME = Path(os.environ.get("ASCENDANT_RUNTIME", HERE.parent / "runtime"))


class Options(AgentOptions):
    arm: Literal["baseline", "policy", "prompt", "combined"] = "baseline"


class AscendantAgent(BaseAgent):
    options_model = Options
    capabilities = AgentCapabilities(atif=True, mcp_servers=True)

    @staticmethod
    def name() -> str:
        return "ascendant"

    def version(self) -> str:
        return "0.1.0"

    async def setup(self, environment: BaseEnvironment) -> None:
        for server in self.mcp_servers:
            expected = "http://browser:8931/mcp" if server.name == "browser" else f"http://mcp.example/{server.name}/mcp"
            if server.name not in {"browser", "baychat", "baymail", "baycal"} or str(server.url) != expected:
                raise ValueError("Unsupported trial server")
        await environment.upload_file(RUNTIME / "node", "/tmp/node")
        await environment.upload_file(RUNTIME / "bridge.bundle", "/tmp/bridge.cjs")
        await environment.upload_file(HERE / "sites.py", "/tmp/sites.py")
        if self.options.arm != "baseline":
            await environment.upload_file(RUNTIME / "candidate.json", "/tmp/candidate.json")
        check = await environment.exec(command="chmod +x /tmp/node && /tmp/node --version")
        if check.return_code or (check.stdout or "").strip() != "v24.20.0":
            raise RuntimeError("Ascendant requires the worker's Linux Node 24.20.0 runtime")

    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        key = self._get_env("OPENAI_API_KEY")
        cap = self._get_env("BENCHMARK_TRIAL_CAP_MICROS")
        if not key or not cap or not cap.isdigit() or int(cap) <= 0:
            raise ValueError("Set OPENAI_API_KEY and a positive BENCHMARK_TRIAL_CAP_MICROS")
        if not self.model_name or not self.model_name.startswith("openai/"):
            raise ValueError("Specify -m openai/<model>")
        model = self.model_name.removeprefix("openai/")
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        links = {"ascendant.trajectory": "agent/trajectory.json"}
        (self.logs_dir / "links.json").write_text(json.dumps(links))
        context.metadata = {**links, "arm": self.options.arm}
        steps = [{"step_id": 1, "source": "user", "message": instruction}]
        try:
            try:
                result = await environment.exec(
                    command="/tmp/node /tmp/bridge.cjs bench-step",
                    cwd="/workspace",
                    env={
                        "OPENAI_API_KEY": key,
                        "OPENAI_MODEL_BENCHMARK": model,
                        "OPENAI_EFFORT_BENCHMARK": self._get_env("OPENAI_EFFORT_BENCHMARK") or "high",
                        "BENCHMARK_TRIAL_CAP_MICROS": cap,
                        "ASCENDANT_INSTRUCTION": instruction,
                        "ASCENDANT_ARM": self.options.arm,
                    },
                )
            except Exception:
                raise RuntimeError("Trial command failed; see Docker service status") from None
            if result.return_code:
                raise RuntimeError(f"Ascendant bridge exited {result.return_code}")
            output = json.loads(result.stdout or "")
            steps.extend(output["steps"])
            context.n_input_tokens = output["inputTokens"]
            context.n_output_tokens = output["outputTokens"]
            context.cost_usd = output["costMicros"] / 1_000_000
            context.metadata.update(output["versions"])
            if output["error"]:
                raise RuntimeError(output["error"])
        finally:
            trace = Trajectory.model_validate({
                "schema_version": "ATIF-v1.7",
                "session_id": self.session_id or environment.session_id,
                "agent": {"name": self.name(), "version": self.version(), "model_name": self.model_name},
                "steps": steps,
                "final_metrics": {
                    "total_prompt_tokens": context.n_input_tokens,
                    "total_completion_tokens": context.n_output_tokens,
                    "total_cost_usd": context.cost_usd,
                    "total_steps": len(steps),
                },
            })
            (self.logs_dir / "trajectory.json").write_text(trace.model_dump_json(exclude_none=True))
