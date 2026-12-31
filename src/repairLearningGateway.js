'use strict';

// Circulation owns the boundary between the immune repair actuator and the learning system.
// The repair engine must not import the learning implementation directly: that would create a
// new immune -> learning cable and defeat the fly-by-wire ratchet. This gateway is the circulation
// side of that wire; it carries the already-bounded repair observation into learning custody.
const { snapshotFiles, recordRepairObservations } = require('./repairLearning');

// The same circulation boundary validates measured test-evolution proof shape.
// Authentication remains with the distinct verifier, not this gateway.
const { validateCandidate, validateProof, REQUIRED_GATES } = require('./scientificLearning');
// Existing circulation boundary: the testing organ may request a read-only
// projection of the brain's actual claims, never acquire or transfer one.
const { auditMutationClaims, claimCovering, assertMutationAllowed } = require('./mutationClaims');
function testRefinementOwnership({claims,conflicts,claimId,approvedPaths}) {
  if(!Array.isArray(claims)||auditMutationClaims(claims).findings.length||!Array.isArray(conflicts))throw Error('Invalid ownership or conflict evidence');
  const claim=claims.find(x=>x.taskId===claimId&&x.status==='active');
  if(!claim||!Array.isArray(approvedPaths)||new Set(approvedPaths).size!==approvedPaths.length)throw Error('Explicit active path scope required');
  for(const file of approvedPaths)if(claimCovering(claims,file)?.taskId!==claimId)throw Error('Unowned approved test path: '+file);
  const blocked=new Set();
  for(const file of approvedPaths){
    try{assertMutationAllowed({claims,conflicts,actor:claim.owner,paths:[file]});}
    catch(error){if(error.operationalCode!=='OPS-0031')throw error;blocked.add(file);}
  }
  return {ownerOf:file=>claimCovering(claims,file)?.taskId||null,blocked};
}
module.exports = { snapshotFiles, recordRepairObservations, validateCandidate, validateProof, REQUIRED_GATES, testRefinementOwnership };
