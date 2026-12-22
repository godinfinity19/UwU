//! A list of servers stepped a round at a time: a page of it a round, each round on after the last server the one
//! before came to, on past the list's end and from its start, so every server is come to within as many rounds as the
//! list holds pages. A fault in one server's step holds back that server alone; three in a row mean the journal or the
//! door is down, and the round ends there.

use std::ops::ControlFlow;

use crate::authority::Stage;
use crate::journal::{Handover, Handovers, JournalFault};
use crate::runner::{Stop, FAULTS_IN_A_ROW};
use crate::state::AllocationId;

/// What one round did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Round<T> {
    pub steps: Vec<T>,
    /// Servers this round read, up to its page; none when it read nothing.
    pub listed: usize,
    /// The list held more than a page: the next round reads on after the last server this one came to.
    pub cut: bool,
    pub stop: Option<Stop>,
}

/// One server's turn in a round.
pub(crate) enum Turn<T> {
    /// Its next step is not due.
    Passed,
    Took(T),
    /// Its step met a journal or a door that did not answer.
    Faulted(T),
}

#[derive(Debug)]
pub(crate) struct Rounds {
    stages: Vec<Stage>,
    page: usize,
    /// The most steps a round takes; the rest of its page waits for the next.
    most: usize,
    /// Where the next round reads on: after this server, when the last round ended short of its list's end.
    cursor: Option<AllocationId>,
}

impl Rounds {
    pub(crate) fn new(stages: Vec<Stage>, page: usize, most: usize) -> Rounds {
        Rounds {
            stages,
            page,
            most,
            cursor: None,
        }
    }

    /// One round: reads the list, then gives each server it read its turn, once, until its steps are spent or faults
    /// come in a row. `told` hears each step as soon as it is taken, so a program stopped in the middle of a round has
    /// said what it did; a `Break` ends the round there.
    pub(crate) fn tick<S: Handovers, T>(
        &mut self,
        store: &mut S,
        mut turn: impl FnMut(&mut S, Handover) -> Turn<T>,
        mut told: impl FnMut(&T) -> ControlFlow<()>,
    ) -> Round<T> {
        let start = self.cursor.take();
        let (listed, cut) = match self.read(store, start.as_ref()) {
            Ok(read) => read,
            Err(fault) => {
                self.cursor = start;
                return Round {
                    steps: Vec::new(),
                    listed: 0,
                    cut: false,
                    stop: Some(Stop::ListUnread(fault)),
                };
            }
        };
        let read = listed.len();
        let mut steps = Vec::new();
        let mut faults_in_a_row = 0;
        let mut last = start;
        let mut stop = None;
        for handover in listed {
            if steps.len() >= self.most {
                stop = Some(Stop::Paced);
                break;
            }
            last = Some(handover.allocation.clone());
            let step = match turn(store, handover) {
                Turn::Passed => continue,
                Turn::Took(step) => {
                    faults_in_a_row = 0;
                    step
                }
                Turn::Faulted(step) => {
                    faults_in_a_row += 1;
                    step
                }
            };
            let answer = told(&step);
            steps.push(step);
            if faults_in_a_row >= FAULTS_IN_A_ROW {
                stop = Some(Stop::FaultsInARow);
                break;
            }
            if answer.is_break() {
                stop = Some(Stop::Interrupted);
                break;
            }
        }
        if cut || stop.is_some() {
            self.cursor = last;
        }
        Round {
            steps,
            listed: read,
            cut,
            stop,
        }
    }

    /// The list from after `start` on, then from its start through `start`, at most a page of it, and whether it held
    /// more.
    fn read<S: Handovers>(
        &self,
        store: &mut S,
        start: Option<&AllocationId>,
    ) -> Result<(Vec<Handover>, bool), JournalFault> {
        let wanted = self.page.saturating_add(1);
        let mut listed = store.handovers(&self.stages, start, wanted)?;
        if let Some(start) = start.filter(|_| listed.len() < wanted) {
            let mut wrapped = store.handovers(&self.stages, None, wanted - listed.len())?;
            wrapped.retain(|handover| handover.allocation <= *start);
            listed.append(&mut wrapped);
        }
        let cut = listed.len() > self.page;
        listed.truncate(self.page);
        Ok((listed, cut))
    }
}
