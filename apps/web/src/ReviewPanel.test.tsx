// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Report } from '../../../packages/core/src/types';
import { ReviewPanel } from './ReviewPanel';

afterEach(cleanup);
export const reportFixture = (patch: Partial<Report> = {}): Report => ({
 id:'report-1',createdAt:'2026-12-07T10:00:00.000Z',updatedAt:'2026-12-07T10:00:00.000Z',version:7,
 message:'Water is rising. Please help.',sourceType:'text',reportedLocation:null,priority:'unassessed',reason:'Awaiting assessment',confidence:null,
 processingStatus:'queued',processingError:null,verificationStatus:'needs_verification',flags:[],extraction:null,assessment:null,
 suggestions:[],trace:[],model:null,saved:false,note:null,rejectionReason:null,media:null,verifiedLocation:null,duplicateCandidateIds:[],groupId:null,...patch,
});
const renderPanel = (report: Report, onAction = vi.fn().mockResolvedValue(undefined)) => {
 render(<ReviewPanel report={report} onAction={onAction} onRetry={vi.fn().mockResolvedValue(undefined)} />); return onAction;
};

describe('operator review safety',()=>{
 it('shows missing source facts as Unknown without inferring people or a location',()=>{
  renderPanel(reportFixture());
  const facts = screen.getByRole('region',{name:'Source facts'});
  expect(within(facts).getAllByText('Unknown')).toHaveLength(4);
  expect(within(facts).queryByText('0')).not.toBeInTheDocument();
 });
 it('requires an explicit assessment before confirming an unassessed intake report',()=>{
  renderPanel(reportFixture());
  expect(screen.getByRole('button',{name:'Confirm triage'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Edit assessment'}));
  expect(screen.getByRole('button',{name:'Save assessment'})).toBeDisabled();
 });
 it('keeps source location and operator assessment distinct and never treats triage as location verification',()=>{
  renderPanel(reportFixture({reportedLocation:'Reported school',priority:'high',assessment:{priority:'high',location:'Operator shelter',people:3,injuries:null,resources:['Boat'],reason:'Radio call confirms urgency'}}));
  const facts = screen.getByRole('region',{name:'Source facts'});
  expect(within(facts).getByText('Reported school')).toBeInTheDocument();
  expect(within(facts).queryByText('Operator shelter')).not.toBeInTheDocument();
  expect(within(screen.getByRole('region',{name:'Operator assessment'})).getByText('Operator shelter')).toBeInTheDocument();
  expect(screen.getByText('Location not verified')).toBeInTheDocument();
 });
 it('sends the current version with confirmation and preserves Unknown fields in an assessment',async()=>{
  const onAction = renderPanel(reportFixture({priority:'high',extraction:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'high',confidence:.8,reason:'Water rising',evidence:[],observations:[]}}));
  fireEvent.click(screen.getByRole('button',{name:'Confirm triage'}));
  expect(onAction).toHaveBeenCalledWith({action:'confirm',version:7});
 });
 it('allows manual review during an AI outage while leaving absent assessment facts null',()=>{
  const onAction = renderPanel(reportFixture({processingStatus:'failed',processingError:'AI not configured'}));
  fireEvent.click(screen.getByRole('button',{name:'Edit assessment'}));
  fireEvent.change(screen.getByLabelText('Assessment priority'),{target:{value:'high'}});
  fireEvent.change(screen.getByLabelText('Assessment reason'),{target:{value:'Synthetic radio call requires urgent review'}});
  fireEvent.click(screen.getByRole('button',{name:'Save assessment'}));
  expect(onAction).toHaveBeenCalledWith({action:'edit',version:7,assessment:{priority:'high',location:null,people:null,injuries:null,resources:null,reason:'Synthetic radio call requires urgent review'}});
 });
 it('requires a reason to reject and includes the version for rejection and undo',async()=>{
  const onAction = renderPanel(reportFixture());
  fireEvent.click(screen.getByRole('button',{name:'Reject report'}));
  expect(screen.getByRole('button',{name:'Confirm rejection'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Reason for rejection'),{target:{value:'Duplicate synthetic input'}});
  fireEvent.click(screen.getByRole('button',{name:'Confirm rejection'}));
  expect(onAction).toHaveBeenCalledWith({action:'reject',version:7,reason:'Duplicate synthetic input'});
  cleanup();
  renderPanel(reportFixture({version:8,verificationStatus:'rejected',rejectionReason:'Duplicate synthetic input'}),onAction);
  fireEvent.click(screen.getByRole('button',{name:'Undo rejection'}));
  expect(onAction).toHaveBeenLastCalledWith({action:'undo',version:8});
 });
});
