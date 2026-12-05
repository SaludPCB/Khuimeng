/** 模型 ID 的短名（去掉供應商前綴）：nvidia/nemotron-3.5-bolt-e4b → nemotron-3.5-bolt-e4b */
export function shortModel(id: string): string {
  return id.split("/").pop() || id;
}
