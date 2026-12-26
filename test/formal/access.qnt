module access {
  type State = { granted: bool, enabled: bool, active: bool }
  pure val empty = { granted: false, enabled: false, active: false }
  pure val ops = Set("grant", "revoke", "enable", "disable")
  pure def advance(s: State, op: str): State =
    if (op == "grant") { ...s, granted: true, active: s.enabled }
    else if (op == "enable") { ...s, enabled: true, active: s.granted }
    else if (op == "disable") { ...s, enabled: false, active: false }
    else { ...s, granted: false, active: false }
  pure def safe(s: State): bool = s.active == (s.granted and s.enabled)
  pure def expand(states: Set[State]): Set[State] =
    states.union(states.map(s => ops.map(op => advance(s, op))).flatten())
  run closureTest = {
    val reachable = expand(expand(Set(empty)))
    assert(expand(reachable) == reachable and reachable.forall(s => safe(s)))
  }
  var state: State
  var event: str
  action init = all { state' = empty, event' = "init" }
  action perform(op: str): bool = all {
    assert(safe(advance(state, op))), state' = advance(state, op), event' = op,
  }
  action step = {
    nondet op = ops.oneOf()
    perform(op)
  }
  run revokeTest = init.then(perform("enable")).then(perform("grant"))
    .then(perform("revoke")).then(perform("grant")).then(perform("disable"))
}
