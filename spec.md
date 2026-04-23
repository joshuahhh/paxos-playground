# Paxos playground

This is a little playground for acting out the Paxos algorithm, and other distributed systems.

I want you to help code up the infrastructure for the simulation & visualization/interaction. No implementing the actual algorithm!

## Backend

We'll have a little API to code up different node types. A node type will have a typed state.

We will also have a Message type, which will be a particular tagged union.

A node type will have a "handleMessage" method. It can read & write the node's state, and also call a "sendMessage" method (which takes a target node address & a Message).

A node can also have "autonomous actions". E.g., a Paxos node will have a "make proposal" action.

## Interface

The interface will be a grid, where each column is a node and each row is an action. We wil also draw horizontal arrows between nodes' columns to represent message sends.

The bottom of a node's column gives us handles to perform actions that are relevant to that node. An autonomous action is represented by a button. (For now, these actions won't be parameterized; they're just buttons.) If you press this button, the autonomous action is performed, and is represented by a cell in the grid. If it sends messages, these will appear below this cell as arrows to the recipient node.

An arrow represents a send, but receipt of messages is controlled interactively by the user. At the tip of the arrow are two little circle buttons: a green circle with a check to deliver, and a red circle with an x to throw the message out. If you click the red circle, the arrow is faded out. If you press the green circle, the recipient's handleMessage method is called, and appears as a block. Etc.
