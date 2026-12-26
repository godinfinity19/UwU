//! `vault://media/analyze`, **private**: passed on as it is, after the check the company's door makes.

use serde_json::Value;

use super::excerpt::check_excerpt;
use super::{Context, Function, Placement};
use crate::answer::Answer;
use crate::company::Call;

pub(super) const ANALYZE: Function = Function {
    id: "vault://media/analyze",
    version: 1,
    placement: Placement::Private,
    run,
};

fn run(context: &Context<'_>, input: &Value) -> (Answer, u32) {
    if let Err(bad) = check_excerpt(input) {
        return (Answer::bad_input(bad.0), 0);
    }
    context.company.call(&Call {
        request_id: context.request_id,
        function: ANALYZE.id,
        version: ANALYZE.version,
        input,
    })
}
